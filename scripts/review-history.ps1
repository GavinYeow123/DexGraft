# Resolve the optional legacy switches and a flat ZIP cache to the same pinned
# inputs. Only the exact verifier module is extracted, never an executable.
function Get-DexGraftHistoryItem([string]$Path) {
    $item=Get-Item -Force -LiteralPath $Path -ErrorAction Stop
    if($item.PSProvider.Name -ne 'FileSystem'){throw 'Expected a local history path.'}
    for($p=$item;$null -ne $p;){
        if($p.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected history input.'}
        $p=if($p.PSIsContainer){$p.Parent}else{$p.Directory}
    }
    return $item
}

# Hash the actual base image, not the adapter tree in current.json. No
# executable or historical module is extracted or run by this check.
function Assert-DexGraftProgramPin($Archive,$Row) {
    $names=[string[]]@('runtime/node.exe','bootstrap/controller.mjs','bootstrap/version-store.mjs',
        'licenses/Node-LICENSE.txt','licenses/Node-extra.txt','licenses/agy-powertools-LICENSE.txt',
        'LICENSE','THIRD_PARTY_NOTICES.md','PRIVACY.md','START-HERE.txt','Maintenance.exe','Launcher.exe')
    [array]::Sort($names,[StringComparer]::Ordinal)
    $parts=foreach($name in $names){
        $entry=$Archive.GetEntry($name)
        if(!$entry -or $entry.Length -lt 1 -or $entry.Length -gt 150MB){throw "Invalid program entry $name in $($Row.version)"}
        $file=$entry.Open()
        try { $sum=(Get-FileHash -InputStream $file -Algorithm SHA256).Hash.ToLowerInvariant() }
        finally { $file.Dispose() }
        "$name $sum"+[char]10
    }
    $bytes=[Text.Encoding]::UTF8.GetBytes(($parts -join ''))
    $actual=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
    if($Row.baseHash -cne $actual){throw "Unexpected $($Row.version) program baseHash. Check the original signed program fingerprint."}
}

function Resolve-DexGraftHistory {
    param([Collections.IDictionary]$Supplied,[string]$Directory,[string]$OutputDirectory,[switch]$RequireFull,$Plan)
    $rows=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'review-history.json') -Raw | ConvertFrom-Json
    # Match the independent native lab and the online predecessor order. Losing
    # a row must not make an incomplete matrix appear complete.
    $expected='R1Zip PreviousZip Previous4Zip Previous5Zip Previous6Zip Previous7Zip Previous8Zip Previous9Zip Previous11Zip Previous12Zip Previous13Zip Previous14Zip Previous15Zip Previous16Zip Previous17Zip Previous18Zip Previous19Zip Previous20Zip Previous21Zip Stable153Zip Stable154Zip Stable155Zip Stable160Zip Stable161Zip Stable162Zip Stable170Zip Stable171Zip Stable172Zip Stable173Zip Stable174Zip Stable175Zip Stable180Zip Stable181Zip Stable190Zip Stable1100Zip Stable1110Zip Stable1120Zip Stable1121Zip'
    # Online-only predecessors still require the original ZIP, verifier and
    # upgrade/rollback checks, without adding a C# installer switch.
    $nativeRows=@($rows | Where-Object { $_.onlineOnly -ne $true })
    foreach($item in $rows | Where-Object onlineOnly){
        if($item.onlineOnly -isnot [bool] -or $item.online -ne $true -or
           $item.id -cnotmatch '^online[0-9]+$' -or $item.parameter -cne "Online$($item.id.Substring(6))Zip" -or
           $item.baseHash -cnotmatch '^[a-f0-9]{64}$' -or $item.native -cnotmatch '^\d+\.\d+\.\d+\.\d+$'){
            throw 'Invalid online-only predecessor.'
        }
    }
    if(($nativeRows.parameter -join ' ') -cne $expected -or
       ($nativeRows.id -join ' ') -cne 'r1 preview preview4 preview5 beta beta1 beta2 beta3 beta5 stable100 stable110 stable120 stable130 stable131 stable140 stable141 stable150 stable151 stable152 stable153 stable154 stable155 stable160 stable161 stable162 stable170 stable171 stable172 stable173 stable174 stable175 stable180 stable181 stable190 stable1100 stable1110 stable1120 stable1121' -or
       (($nativeRows | Where-Object online).id -join ' ') -cne 'beta3 beta5 stable100 stable110 stable120 stable130 stable131 stable140 stable141 stable150 stable151 stable152 stable153 stable154 stable155 stable160 stable161 stable162 stable170 stable171 stable172 stable173 stable174 stable175 stable180 stable181 stable190 stable1100 stable1110 stable1120 stable1121'){
        throw 'Unexpected historical review matrix.'
    }
    $cache=@{}
    if($Directory){
        $folder=Get-DexGraftHistoryItem $Directory
        if(!$folder.PSIsContainer){throw 'HistoryDirectory must be a directory.'}
        foreach($zip in Get-ChildItem -LiteralPath $folder.FullName -File -Filter '*.zip' -Force){
            $file=Get-DexGraftHistoryItem $zip.FullName
            $cache[(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash]=$file.FullName
        }
    }
    $result=@{native=@();online=@();notices=@();present=@();missing=@()}
    $verifiers=@{}
    foreach($row in $rows){
        if($row.adapter -cnotmatch '^\d+\.\d+\.\d+$' -or $row.archiveSha256 -cnotmatch '^[a-f0-9]{64}$' -or
           $row.verifierSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'Invalid history pin.'}
        if($Plan -and $row.id -cnotin $Plan.required){continue}
        $path=$cache[$row.archiveSha256]
        if($Supplied.ContainsKey($row.parameter)){
            $path=(Get-DexGraftHistoryItem $Supplied[$row.parameter]).FullName
        }
        if(!$path){
            $result.missing+=$row.id
            if($row.online){$result.online+='-'}
            continue
        }
        # Hash and inspect through one read-only handle. Both downstream labs
        # independently validate their ZIPs, and notices rehashes before import.
        $stream=[IO.File]::OpenRead($path)
        try {
            if((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne $row.archiveSha256){
                throw "Expected the original $($row.version) portable ZIP."
            }
            $stream.Position=0
            $archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Read,$true)
            try {
                if($RequireFull -and $row.online){Assert-DexGraftProgramPin $archive $row}
                $slot="versions/$($row.adapter)/src/update-package.mjs"
                $entries=@($archive.Entries | Where-Object FullName -EQ $slot)
                if($entries.Count -ne 1 -or $entries[0].FullName -cne $slot -or $entries[0].Length -lt 1 -or $entries[0].Length -gt 32768){
                    throw "Unexpected $($row.version) verifier."
                }
                $verifier=Join-Path $OutputDirectory "$($row.id)-verifier.mjs"
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entries[0],$verifier,$false)
                if((Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash -ne $row.verifierSha256){
                    throw "Unexpected $($row.version) verifier digest."
                }
            } finally {$archive.Dispose()}
        } finally {$stream.Dispose()}
        $result.present+=$row.id
        if(!$row.onlineOnly -and (!$Plan -or $row.id -cin $Plan.native)){$result.native+=@("-$($row.parameter)",$path)}
        if($Plan){$verifiers["$($row.native)/$($row.verifierSha256)"]=$verifier}
        else{$result.notices+=@("--$($row.id)-verifier",$verifier)}
        if($row.online -and (!$Plan -or $row.id -cin $Plan.online)){$result.online+=$path}
    }
    if($result.missing.Count){
        $warning="Incomplete history. Missing: $($result.missing -join ', ')"
        if($RequireFull){throw $warning}
        Write-Warning $warning
    }
    if($Plan){
        if(!$RequireFull -or ($result.present -join ',') -cne ($Plan.required -join ',')){throw 'Missing required history'}
        foreach($row in $rows){
            $verifier=$verifiers["$($row.native)/$($row.verifierSha256)"]
            if(!$verifier){throw "Missing independent signature verifier for $($row.id)"}
            $result.notices+=@("--$($row.id)-verifier",$verifier)
        }
    }
    return $result
}
