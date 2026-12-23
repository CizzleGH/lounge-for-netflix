$ErrorActionPreference = 'Stop'
$target = Join-Path $PSScriptRoot 'target'
$dist = Join-Path $PSScriptRoot 'dist'
$manifest = Join-Path $PSScriptRoot 'Cargo.toml'
cargo build --locked --release --manifest-path $manifest --target-dir $target
if ($LASTEXITCODE -ne 0) { throw "Cargo build failed ($LASTEXITCODE)." }
New-Item -ItemType Directory -Path $dist -Force | Out-Null
$executable = Join-Path $dist 'Lounge for Netflix.exe'
Copy-Item -LiteralPath (Join-Path $target 'release\lounge-netflix.exe') -Destination $executable
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'src/framing/LICENSE-U2NET') -Destination (Join-Path $dist 'LICENSE-U2NET.txt') -Force
Write-Output $executable
