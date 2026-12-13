# Windows, run with the directory created by scripts/build-icons.mjs.
# WIC decodes the ICO. Check every ICNS entry as PNG, without claiming a Mac test.
param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationCore

function Test-DexGraftFrame($Frame, [int]$Size) {
    if ($Frame.PixelWidth -ne $Size -or $Frame.PixelHeight -ne $Size) {throw "Wrong dimensions at $Size"}
    $image=[Windows.Media.Imaging.FormatConvertedBitmap]::new($Frame,[Windows.Media.PixelFormats]::Bgra32,$null,0)
    $rgba=[byte[]]::new(4*$Size*$Size)
    $image.CopyPixels($rgba,$Size*4,0)
    if ($rgba[3] -ne 0 -or $rgba[4*($Size/2)*($Size+1)+3] -ne 255) {throw "Unexpected tile alpha at $Size"}
    # Require both halves of the mark, allowing for small-size antialiasing.
    $purple=0; $light=0
    $step=[Math]::Max(1,[int][Math]::Floor($Size/32))
    for ($y=0;$y -lt $Size;$y+=$step) {
        for ($x=0;$x -lt $Size;$x+=$step) {
            $p=4*($y*$Size+$x)
            if ($rgba[$p+3] -lt 245 -or $rgba[$p] -lt 195) {continue}
            if ($x -lt $Size/2 -and $rgba[$p+1] -lt 165 -and $rgba[$p+2] -gt 100) {$purple++}
            if ($x -ge $Size/2 -and $rgba[$p+1] -gt 165 -and $rgba[$p+2] -gt 145) {$light++}
        }
    }
    if ($purple -lt 2 -or $light -lt 2) {throw "Missing mark colors at $Size"}
}

$ico=(Resolve-Path -LiteralPath (Join-Path $Directory 'DexGraft.ico')).Path
$decoder=[Windows.Media.Imaging.IconBitmapDecoder]::new([Uri]$ico,'PreservePixelFormat','OnLoad')
$expected=16,20,24,32,40,48,64,128,256
if ($decoder.Frames.Count -ne $expected.Length) {throw 'ICO frame count'}
for ($i=0;$i -lt $expected.Length;$i++) {
    Test-DexGraftFrame $decoder.Frames[$i] $expected[$i]
}
"Windows ICO verified: $($expected -join ', ') px"

$bytes=[IO.File]::ReadAllBytes((Resolve-Path -LiteralPath (Join-Path $Directory 'DexGraft.icns')).Path)
function Get-DexGraftLength([int]$Offset) {
    return [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($bytes,$Offset+4))
}
if ([Text.Encoding]::ASCII.GetString($bytes,0,4) -cne 'icns' -or (Get-DexGraftLength 0) -ne $bytes.Length) {
    throw 'ICNS header'
}
$slots=@{icp4=16;icp5=32;icp6=64;ic07=128;ic08=256;ic09=512;ic10=1024;ic11=32;ic12=64;ic13=256;ic14=512}
for ($pos=8;$pos -lt $bytes.Length;$pos+=$length) {
    $id=[Text.Encoding]::ASCII.GetString($bytes,$pos,4)
    $length=Get-DexGraftLength $pos
    if ($id -cnotin $slots.Keys -or $length -le 8 -or $length -gt ($bytes.Length-$pos)) {throw "Invalid ICNS slot $id"}
    $stream=[IO.MemoryStream]::new($bytes,($pos+8),($length-8),$false)
    try {
        $png=[Windows.Media.Imaging.PngBitmapDecoder]::new($stream,'PreservePixelFormat','OnLoad')
        Test-DexGraftFrame $png.Frames[0] $slots[$id]
    } finally {$stream.Dispose()}
    $slots.Remove($id)
}
if ($slots.Count) {throw 'Missing ICNS slots'}
'ICNS container and 11 PNG entries verified (16-1024 px). Check on macOS before shipping.'
