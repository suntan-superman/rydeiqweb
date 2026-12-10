[CmdletBinding()]
param(
  [ValidateSet('all','core','bidding','payments','reservations','reliability','communications','administration')]
  [string] $Category = 'all',
  [string] $FunctionsRoot = '',
  [string] $OutputDirectory = ''
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (-not $FunctionsRoot) { $FunctionsRoot = Join-Path (Split-Path -Parent $repo) 'RydeIQFunctions\functions' }
$arguments = @((Join-Path $PSScriptRoot 'run-anyryde-regression.cjs'), '--category', $Category, '--functions', $FunctionsRoot)
if ($OutputDirectory) { $arguments += @('--output', $OutputDirectory) }
& node @arguments
exit $LASTEXITCODE
