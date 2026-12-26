# Build the Windows operator app. Run from the repository root. vm-package.ps1 runs it beside the Rust compiler,
# at idle priority: Rust takes longer, so it goes first.
$ErrorActionPreference = 'Stop'
(Get-Process -Id $PID).PriorityClass = 'Idle'
Set-Location ui
flutter pub get --enforce-lockfile
if ($LASTEXITCODE) { throw 'Could not restore the Flutter lockfile' }
flutter test --no-pub --reporter expanded test/operator_contract_test.dart
if ($LASTEXITCODE) { throw 'Operator contract failed' }
flutter build windows --release --no-pub --build-name ($env:VERSION -replace '-.*$', '') --build-number $env:GITHUB_RUN_NUMBER
if ($LASTEXITCODE) { throw "flutter build exited with $LASTEXITCODE" }
