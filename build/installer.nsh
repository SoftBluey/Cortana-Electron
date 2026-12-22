!macro customInstall
  ; Launch the freshly installed app even when an upgrade retained a stale link.
  StrCpy $launchLink "$appExe"

  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    ; Restore the installer-managed target while respecting a removed shortcut.
    ; The standard installer already makes the correct link on a fresh install.
    ${if} $keepShortcuts == "true"
    ${andIf} ${FileExists} "$newStartMenuLink"
      ClearErrors
      CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ${ifNot} ${Errors}
        WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
      ${endIf}
      ClearErrors
    ${endIf}
  !endif
!macroend

!macro customUnInstall
  IfFileExists "$PROGRAMFILES64\CortanaElectron\hfp-rfcomm.ps1" 0 +2
    nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PROGRAMFILES64\CortanaElectron\hfp-rfcomm.ps1" -UninstallEtwService'
!macroend
