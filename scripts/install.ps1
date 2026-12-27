# Installs the newest version of Vreno Code on Windows for the current user, without admin rights.
# Usage: irm https://raw.githubusercontent.com/marlon14421/vreno-code/main/scripts/install.ps1 | iex

& {
    $ErrorActionPreference = "Stop"
    $ProgressPreference = "SilentlyContinue"
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $latest = Invoke-RestMethod -UseBasicParsing "https://github.com/marlon14421/vreno-code/releases/latest/download/latest.json"
    $url = $latest.platforms."windows-x86_64".url
    if (-not $url) { throw "No Windows version was found." }
    $file = Join-Path ([IO.Path]::GetTempPath()) "vreno-code-setup-$([guid]::NewGuid().ToString('N')).exe"
    try {
        Write-Host "Downloading Vreno Code $($latest.version)"
        Invoke-WebRequest -UseBasicParsing $url -OutFile $file
        Write-Host "Installing"
        $setup = Start-Process $file -ArgumentList "/S" -Wait -PassThru
        if ($setup.ExitCode -ne 0) { throw "The installer ended with code $($setup.ExitCode)." }
    } finally {
        Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
    }
    Write-Host "Done. You can find Vreno Code in the Start menu."
}
