param(
  [switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$buildOutput = Join-Path $env:TEMP ('taskflow-update-' + [guid]::NewGuid().ToString('N'))

try {
  & npm.cmd run dist -- "--config.directories.output=$buildOutput"
  if ($LASTEXITCODE -ne 0) {
    throw "Build failed with exit code $LASTEXITCODE."
  }

  $package = Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json
  $installerName = '{0} Setup {1}.exe' -f $package.build.productName, $package.version
  $installerPath = Join-Path $buildOutput $installerName

  if (-not (Test-Path -LiteralPath $installerPath -PathType Leaf)) {
    throw "The generated installer was not found: $installerPath"
  }

  if (-not $BuildOnly) {
    $installer = Start-Process -FilePath $installerPath -Wait -PassThru
    if ($installer.ExitCode -ne 0) {
      throw "Installer exited with code $($installer.ExitCode)."
    }
  }
}
finally {
  if (Test-Path -LiteralPath $buildOutput) {
    Remove-Item -LiteralPath $buildOutput -Recurse -Force
  }
}
