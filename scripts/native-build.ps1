#requires -Version 7.4
# Build with the Roslyn assemblies included with PowerShell 7. Reference the
# desktop .NET Framework, never the PowerShell runtime. No NuGet or network.
function New-DexGraftNative {
    param([string]$OutputPath,[string[]]$Sources,[string]$Icon,[string]$Manifest,
          [string]$Bundle,[string]$Links)
    $framework=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
    $names='mscorlib','System','System.Core','System.Drawing','System.Windows.Forms','System.Xml','System.IO.Compression','System.Web.Extensions'
    [Microsoft.CodeAnalysis.MetadataReference[]]$refs=foreach($name in $names){
        [Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile((Join-Path $framework "$name.dll"))
    }
    $symbols=@('DEXGRAFT_REVIEW')
    if($Bundle){$symbols+='SETUP'}
    $parse=[Microsoft.CodeAnalysis.CSharp.CSharpParseOptions]::Default.WithPreprocessorSymbols([string[]]$symbols)
    [Microsoft.CodeAnalysis.SyntaxTree[]]$trees=foreach($source in $Sources){
        $code=[IO.File]::ReadAllText($source,[Text.UTF8Encoding]::new($false,$true))
        [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText($code,$parse,[IO.Path]::GetFileName($source))
    }
    $options=[Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::WindowsApplication)
    $options=$options.WithPlatform([Microsoft.CodeAnalysis.Platform]::X64).WithOptimizationLevel(
        [Microsoft.CodeAnalysis.OptimizationLevel]::Release).WithDeterministic($true).WithConcurrentBuild($false)
    $compile=[Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create([IO.Path]::GetFileNameWithoutExtension($OutputPath),$trees,$refs,$options)
    $resources=[Collections.Generic.List[Microsoft.CodeAnalysis.ResourceDescription]]::new()
    if($Bundle){
        $resources.Add([Microsoft.CodeAnalysis.ResourceDescription]::new('bundle',[Func[IO.Stream]]{[IO.File]::OpenRead($Bundle)},$true))
        $hostScript=Join-Path (Split-Path $Links -Parent) 'windows.ps1'
        $resources.Add([Microsoft.CodeAnalysis.ResourceDescription]::new('host',[Func[IO.Stream]]{[IO.File]::OpenRead($hostScript)},$true))
        $resources.Add([Microsoft.CodeAnalysis.ResourceDescription]::new('links',[Func[IO.Stream]]{[IO.File]::OpenRead($Links)},$true))
    }
    # A switch may have moved even bootstrap, current.json or versions.
    # Both executables carry a complete, independent recovery module set.
    $src=Split-Path $Links -Parent
    foreach($name in 'recover-online.mjs','version-store.mjs','full-update.mjs','updates.mjs','update-package.mjs',
        'product-release.mjs','release-source.mjs','update-network.mjs','network-env.mjs','settings.mjs','windows.ps1','shortcuts.ps1'){
        $path=if($name -eq 'recover-online.mjs'){Join-Path (Split-Path $src -Parent) 'bootstrap/controller.mjs'}else{Join-Path $src $name}
        $reader={ [IO.File]::OpenRead($path) }.GetNewClosure()
        $resources.Add([Microsoft.CodeAnalysis.ResourceDescription]::new("recovery.$name",[Func[IO.Stream]]$reader,$true))
    }
    $appManifest=$iconFile=$win32=$output=$null
    try {
        $appManifest=[IO.File]::OpenRead($Manifest)
        $iconFile=[IO.File]::OpenRead($Icon)
        $win32=$compile.CreateDefaultWin32Resources($true,$false,$appManifest,$iconFile)
        $output=[IO.File]::Open($OutputPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
        $result=$compile.Emit($output,$null,$null,$win32,$resources,$null,[Threading.CancellationToken]::None)
        if(!$result.Success){throw (($result.Diagnostics | ForEach-Object {$_.ToString()}) -join [Environment]::NewLine)}
    } finally {
        foreach($stream in @($output,$win32,$iconFile,$appManifest)){if($stream){$stream.Dispose()}}
    }
}

function New-DexGraftArchive {
    param([string]$Directory,[string]$Destination)
    $files=[IO.Directory]::GetFiles($Directory,'*',[IO.SearchOption]::AllDirectories)
    [Array]::Sort($files,[StringComparer]::Ordinal)
    $archive=[IO.Compression.ZipFile]::Open($Destination,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach($file in $files){
            $name=[IO.Path]::GetRelativePath($Directory,$file).Replace('\','/')
            $entry=$archive.CreateEntry($name,[IO.Compression.CompressionLevel]::Optimal)
            $entry.LastWriteTime=[DateTimeOffset]::new(1980,1,1,0,0,0,[TimeSpan]::Zero)
            $entry.ExternalAttributes=0
            $stream=$entry.Open()
            try{
                $inputFile=[IO.File]::OpenRead($file)
                try{$inputFile.CopyTo($stream)}finally{$inputFile.Dispose()}
            }finally{$stream.Dispose()}
        }
    }finally{$archive.Dispose()}
}
