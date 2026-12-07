# Sends an over-the-air (OTA) update to installed Glassnik builds with EAS Update.
# Only JavaScript / asset changes can go this way. New native libraries,
# permissions or icon changes still need a new build.
#
# Usage (from the project folder):
#   .\scripts\publish-update.ps1 -Message "Fix feed links"
#   .\scripts\publish-update.ps1 -Message "Fix feed links" -Channel preview
#   .\scripts\publish-update.ps1 -Message "Fix feed links" -Channel kazi-test
#
# kazi-test reaches only the test APK built with the kazi-test profile
# (Kazi's phone). 'all' means preview + production and never kazi-test.
#
# Local .env values (local backend address, local AI edit server) must never
# reach users, so .env loading is switched off and the live backend is set here.
param(
  [Parameter(Mandatory = $true)][string]$Message,
  [ValidateSet('all', 'preview', 'production', 'kazi-test')][string]$Channel = 'all'
)

$ErrorActionPreference = 'Stop'
$env:EXPO_NO_DOTENV = '1'
$env:EXPO_PUBLIC_API_URL = 'https://glassnik-backend-vub3pcnoma-ts.a.run.app'

$channels = if ($Channel -eq 'all') { @('preview', 'production') } else { @($Channel) }
foreach ($c in $channels) {
  Write-Host "Publishing to channel '$c' ..."
  # --environment loads the EAS environment variables (preview / production);
  # the CLI lists them in its output. kazi-test uses the preview ones.
  $envName = if ($c -eq 'production') { 'production' } else { 'preview' }
  npx eas-cli update --channel $c --environment $envName --message $Message --non-interactive
  if ($LASTEXITCODE -ne 0) { throw "eas update failed for channel $c" }
}

Remove-Item Env:EXPO_NO_DOTENV -ErrorAction SilentlyContinue
Remove-Item Env:EXPO_PUBLIC_API_URL -ErrorAction SilentlyContinue
Write-Host 'Done. Phones pick the update up the next time the app is opened (it is applied on the launch after that).'
