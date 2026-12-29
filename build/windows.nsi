Unicode true
!include MUI2.nsh
!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh
Name "Orion Harness"
Caption "Orion Harness Setup"
BrandingText "OrionLabs"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Orion Harness"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIProductVersion "1.0.0.0"
VIAddVersionKey /LANG=1033 "ProductName" "Orion Harness"
VIAddVersionKey /LANG=1033 "FileDescription" "Orion Harness Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "1.0.0"
VIAddVersionKey /LANG=1033 "ProductVersion" "1.0.0"
VIAddVersionKey /LANG=1033 "CompanyName" "OrionLabs"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright 2026 Adolfo GM, OrionLabs"

!define MUI_ICON "${SOURCE}\assets\orion.ico"
!define MUI_UNICON "${SOURCE}\assets\orion.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${WIZARD}"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${WIZARD}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Orion Harness"
!define MUI_WELCOMEPAGE_TEXT "Orion Harness brings local and cloud AI models into your project folders.$\r$\n$\r$\nThis installs the desktop app and the bundled llama.cpp engine for your Windows account. Model weights are separate.$\r$\n$\r$\nClose Orion Harness before installing an update."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Orion Harness.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Orion Harness"
!define MUI_FINISHPAGE_TITLE "Orion Harness is ready"
!define MUI_FINISHPAGE_TEXT "Add a project, then choose a GGUF file or connect a model provider in Models & APIs."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
Page custom Options OptionsLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Var Desk
Var MenuBox
Var AddDesk
Var AddMenu
Var Portable
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\OrionHarness"

Function .onInit
  SetShellVarContext current
  StrCpy $AddDesk ${BST_CHECKED}
  StrCpy $AddMenu ${BST_CHECKED}
  StrCpy $Portable "0"
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/PORTABLE" $1
  ${IfNot} ${Errors}
    StrCpy $Portable "1"
  ${EndIf}
FunctionEnd
Function Options
  !insertmacro MUI_HEADER_TEXT "Shortcuts" "Choose where to find Orion Harness."
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 2u 100% 20u "Create shortcuts for this Windows account."
  Pop $0
  ${NSD_CreateCheckbox} 0 34u 100% 16u "Create a desktop shortcut"
  Pop $Desk
  ${NSD_SetState} $Desk $AddDesk
  ${NSD_CreateCheckbox} 0 57u 100% 16u "Add Orion Harness to the Start menu"
  Pop $MenuBox
  ${NSD_SetState} $MenuBox $AddMenu
  ${NSD_CreateLabel} 0 98u 100% 38u "Your projects, chats and API settings are stored separately. No language model weights will be downloaded."
  Pop $0
  nsDialogs::Show
FunctionEnd
Function OptionsLeave
  ${NSD_GetState} $Desk $AddDesk
  ${NSD_GetState} $MenuBox $AddMenu
FunctionEnd
; A fresh installation must never merge into an unrelated nonempty folder.
; A valid update marker allows this per-user app to be reinstalled in place.
Function CheckLocation
  ClearErrors
  IfFileExists "$INSTDIR\orion-harness.install" 0 checkContents
  IfFileExists "$INSTDIR\resources\app\NOTICE" 0 checkContents
  FileOpen $0 "$INSTDIR\orion-harness.install" r
  IfErrors reject
  FileRead $0 $1
  FileClose $0
  StrCpy $2 $1 9
  StrCmp $2 "OrionLabs" acceptable reject
  checkContents:
    ClearErrors
    FindFirst $0 $1 "$INSTDIR\*.*"
    IfErrors acceptable
  examine:
    StrCmp $1 "." advance
    StrCmp $1 ".." advance
    FindClose $0
    Goto reject
  advance:
    ClearErrors
    FindNext $0 $1
    IfErrors empty examine
  empty:
    FindClose $0
  acceptable:
    ClearErrors
    Return
  reject:
    SetErrors
FunctionEnd
Function .onVerifyInstDir
  Call CheckLocation
  IfErrors 0 valid
  Abort
  valid:
FunctionEnd
Section "Orion Harness"
  SetShellVarContext current
  Call CheckLocation
  IfErrors 0 installFiles
    MessageBox MB_ICONSTOP|MB_OK "Choose an empty folder or an existing Orion installation." /SD IDOK
    Abort
  installFiles:
  SetOutPath "$INSTDIR"
  SetOverwrite on
  ClearErrors
  File /r "${PAYLOAD}\*.*"
  IfErrors failInstall
  SetOutPath "$INSTDIR"
  FileOpen $0 "$INSTDIR\orion-harness.install" w
  FileWrite $0 "OrionLabs 1.0.0"
  FileClose $0
  ${If} $Portable != "1"
    WriteUninstaller "$INSTDIR\Uninstall Orion Harness.exe"
    ${If} $AddDesk == ${BST_CHECKED}
      CreateShortCut "$DESKTOP\Orion Harness.lnk" "$INSTDIR\Orion Harness.exe" "" "$INSTDIR\Orion Harness.exe" 0 SW_SHOWNORMAL "" "Orion Harness"
    ${EndIf}
    ${If} $AddMenu == ${BST_CHECKED}
      CreateShortCut "$SMPROGRAMS\Orion Harness.lnk" "$INSTDIR\Orion Harness.exe" "" "$INSTDIR\Orion Harness.exe" 0 SW_SHOWNORMAL "" "Orion Harness"
    ${EndIf}
    WriteRegStr HKCU "${UNKEY}" "DisplayName" "Orion Harness"
    WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "1.0.0"
    WriteRegStr HKCU "${UNKEY}" "Publisher" "OrionLabs"
    WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Orion Harness.exe,0"
    WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall Orion Harness.exe"'
    WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
    WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${SIZE}
  ${EndIf}
  Goto done
  failInstall:
  MessageBox MB_ICONSTOP|MB_OK "Could not write all files. Close Orion Harness and retry." /SD IDOK
  Abort
  done:
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  IfFileExists "$INSTDIR\orion-harness.install" 0 stop
  IfFileExists "$INSTDIR\resources\app\NOTICE" 0 stop
  Delete "$DESKTOP\Orion Harness.lnk"
  Delete "$SMPROGRAMS\Orion Harness.lnk"
  DeleteRegKey HKCU "${UNKEY}"
  !include "${REMOVE_LIST}"
  Delete "$INSTDIR\orion-harness.install"
  Delete "$INSTDIR\Uninstall Orion Harness.exe"
  RMDir "$INSTDIR"
  Goto finished
  stop:
  MessageBox MB_ICONSTOP|MB_OK "Orion installation marker missing. No files were removed." /SD IDOK
  Abort
  finished:
SectionEnd
