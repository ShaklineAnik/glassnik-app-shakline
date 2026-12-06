# Sends an over-the-air (OTA) update to installed Glassnik builds with EAS Update.
# Only JavaScript / asset changes can go this way. New native libraries,
# permissions or icon changes still need a new build.
#
# Usage (from the project folder):
#   .\scripts\publish-update.ps1 -Message "Fix feed links"
#   .\scripts\publish-update.ps1 -Message "Fix feed links" -Channel preview
#
# Local .env values (local backend address, local AI edit server) must never
# reach users, so .env loading is switched off and the live backend is set here.
param(
  [Parameter(Mandatory = $true)][string]$Message,
  [ValidateSet('all', 'preview', 'production')][string]$Channel = 'all'
)

$ErrorActionPreference = 'Stop'
$env:EXPO_NO_DOTENV = '1'
$env:EXPO_PUBLIC_API_URL = 'https://glassnik-backend-vub3pcnoma-ts.a.run.app'

$channels = if ($Channel -eq 'all') { @('preview', 'production') } else { @($Channel) }
foreach ($c in $channels) {
  Write-Host "Publishing to channel '$c' ..."
  # --environment loads any EAS environment variables for the same name
  # (preview / production); the CLI lists them in its output.
  npx eas-cli update --channel $c --environment $c --message $Message --non-interactive
  if ($LASTEXITCODE -ne 0) { throw "eas update failed for channel $c" }
}

Remove-Item Env:EXPO_NO_DOTENV -ErrorAction SilentlyContinue
Remove-Item Env:EXPO_PUBLIC_API_URL -ErrorAction SilentlyContinue
Write-Host 'Done. Phones pick the update up the next time the app is opened (it is applied on the launch after that).'
