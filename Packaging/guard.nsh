; Included in the common install section after CHECK_APP_RUNNING, also for /S and --updated.
Var /GLOBAL GuardOld
Var /GLOBAL GuardUser
Var /GLOBAL GuardStatus
Var /GLOBAL GuardUninstall
ReadRegStr $GuardOld SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
ReadRegStr $GuardUser HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
ReadRegStr $GuardUninstall SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
${If} $GuardUninstall != ""
${AndIf} $GuardOld == ""
  Goto guardFailed
${EndIf}
!ifdef UNINSTALL_REGISTRY_KEY_2
  ReadRegStr $GuardUninstall SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
  ${If} $GuardUninstall != ""
  ${AndIf} $GuardOld == ""
    Goto guardFailed
  ${EndIf}
!endif
SetOverwrite on
ClearErrors
File "/oname=$PLUGINSDIR\SignageGuard.exe" "@GUARD_EXE@"
IfErrors guardFailed
ClearErrors
ExecWait '"$PLUGINSDIR\SignageGuard.exe" prepare "$INSTDIR|" "$GuardOld|" "$GuardUser|" "$installMode"' $GuardStatus
IfErrors guardFailed
StrCmp $GuardStatus "0" guardVerified
guardFailed:
  MessageBox MB_ICONSTOP|MB_OK "Upgrade gestopt. Controleer de opslag en de meldingen in Signage Beheer Backups onder lokale appgegevens." /SD IDOK
  SetErrorLevel 23
  Abort
guardVerified:
