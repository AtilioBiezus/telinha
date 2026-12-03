; Instalador simples da Telinha (instala só pro usuário, sem pedir administrador — igual ao Discord)
; Gerado por scripts/make-installer.mjs. Uso: makensis -DVERSION=x.y.z -DSRC=<pasta win-unpacked> -DOUT=<arquivo.exe> installer.nsi
Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define APPNAME "Telinha"
!define APPEXE "Telinha.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Telinha"

Name "${APPNAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Telinha"
RequestExecutionLevel user
BrandingText "Telinha ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Telinha"
VIAddVersionKey "FileDescription" "Instalador da Telinha"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Telinha"

!include "MUI2.nsh"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APPEXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir a Telinha agora"
!define MUI_FINISHPAGE_TITLE "Telinha instalada!"
!define MUI_FINISHPAGE_TEXT "Ela já está no Menu Iniciar e na Área de Trabalho. Passe seu PIN pros amigos e bom jogo."
!define MUI_LICENSEPAGE_TEXT_TOP "Como a Telinha usa a internet (leia antes de instalar):"
!define MUI_LICENSEPAGE_BUTTON "Instalar"
!insertmacro MUI_PAGE_LICENSE "${PRIVACY}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "Telinha" SecMain
  ; fecha a Telinha se estiver aberta (atualização por cima)
  nsExec::Exec 'taskkill /F /IM "${APPEXE}" /T'
  Sleep 800
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Desinstalar Telinha.exe"

  CreateShortCut "$DESKTOP\Telinha.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0
  CreateShortCut "$SMPROGRAMS\Telinha.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0

  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "Telinha"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "Telinha"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${APPEXE}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Desinstalar Telinha.exe"'
  WriteRegStr HKCU "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Desinstalar Telinha.exe" /S'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${APPEXE}" /T'
  Sleep 800
  Delete "$DESKTOP\Telinha.lnk"
  Delete "$SMPROGRAMS\Telinha.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Telinha"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.telinha.app"
  DeleteRegKey HKCU "${UNINSTKEY}"
  RMDir /r "$INSTDIR"
SectionEnd
