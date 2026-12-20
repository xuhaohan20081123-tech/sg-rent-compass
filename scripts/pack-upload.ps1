param(
    [string]$OutFile = '..\sg-rent-compass-upload.zip'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ProjectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$ProductionEntries = @(
    'index.html',
    'styles.css',
    'robots.txt',
    'sitemap.xml',
    '_headers',
    'vercel.json',
    'src',
    'guides'
)

if ([System.IO.Path]::IsPathRooted($OutFile)) {
    $OutPath = [System.IO.Path]::GetFullPath($OutFile)
} else {
    $OutPath = [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $OutFile))
}

$DirectorySeparator = [System.IO.Path]::DirectorySeparatorChar
foreach ($entry in $ProductionEntries) {
    $ProtectedPath = [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $entry))
    $ProtectedPrefix = $ProtectedPath.TrimEnd('\', '/') + $DirectorySeparator
    if (
        $OutPath.Equals($ProtectedPath, [System.StringComparison]::OrdinalIgnoreCase) -or
        $OutPath.StartsWith($ProtectedPrefix, [System.StringComparison]::OrdinalIgnoreCase)
    ) {
        throw "Refusing to write the archive inside a production asset: $entry"
    }
}

if (Test-Path -LiteralPath $OutPath -PathType Container) {
    throw "Output path is a directory, not a zip file: $OutPath"
}

$FilesToPack = New-Object 'System.Collections.Generic.List[System.IO.FileInfo]'
foreach ($entry in $ProductionEntries) {
    $EntryPath = Join-Path $ProjectRoot $entry
    if (-not (Test-Path -LiteralPath $EntryPath)) {
        throw "Required production asset is missing: $entry"
    }

    $Item = Get-Item -LiteralPath $EntryPath
    if ($Item.PSIsContainer) {
        $Children = Get-ChildItem -LiteralPath $EntryPath -File -Recurse | Sort-Object FullName
        foreach ($Child in $Children) {
            $FilesToPack.Add($Child)
        }
    } else {
        $FilesToPack.Add($Item)
    }
}

$OutputDirectory = Split-Path -Parent $OutPath
if (-not (Test-Path -LiteralPath $OutputDirectory)) {
    New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
}
if (Test-Path -LiteralPath $OutPath -PathType Leaf) {
    Remove-Item -LiteralPath $OutPath -Force
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$Archive = [System.IO.Compression.ZipFile]::Open(
    $OutPath,
    [System.IO.Compression.ZipArchiveMode]::Create
)
try {
    $RootPrefix = $ProjectRoot.TrimEnd('\', '/') + $DirectorySeparator
    foreach ($File in $FilesToPack) {
        $RelativePath = $File.FullName.Substring($RootPrefix.Length).Replace('\', '/')
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $Archive,
            $File.FullName,
            $RelativePath,
            [System.IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
    }
} finally {
    $Archive.Dispose()
}

Write-Output "Created: $OutPath"
Write-Output "Entries ($($FilesToPack.Count)):"
foreach ($File in $FilesToPack) {
    $RootPrefix = $ProjectRoot.TrimEnd('\', '/') + $DirectorySeparator
    $RelativePath = $File.FullName.Substring($RootPrefix.Length).Replace('\', '/')
    Write-Output "  $RelativePath"
}
