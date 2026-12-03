; Instalador simples do DaTela (instala só pro usuário, sem pedir administrador — igual ao Discord)
; Gerado por scripts/make-installer.mjs. Uso: makensis -DVERSION=x.y.z -DSRC=<pasta win-unpacked> -DOUT=<arquivo.exe> installer.nsi
Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define APPNAME "DaTela"
!define APPEXE "DaTela.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DaTela"

Name "${APPNAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\DaTela"
RequestExecutionLevel user
BrandingText "DaTela ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "DaTela"
VIAddVersionKey "FileDescription" "Instalador do DaTela"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "DaTela"

!include "MUI2.nsh"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APPEXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o DaTela agora"
!define MUI_FINISHPAGE_TITLE "DaTela instalado!"
!define MUI_FINISHPAGE_TEXT "Ela já está no Menu Iniciar e na Área de Trabalho. Passe seu PIN pros amigos e bom jogo."
!define MUI_LICENSEPAGE_TEXT_TOP "Como o DaTela usa a internet (leia antes de instalar):"
!define MUI_LICENSEPAGE_BUTTON "Instalar"
!insertmacro MUI_PAGE_LICENSE "${PRIVACY}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "DaTela" SecMain
  ; fecha o DaTela se estiver aberto (atualização por cima)
  nsExec::Exec 'taskkill /F /IM "${APPEXE}" /T'
  Sleep 800
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Desinstalar DaTela.exe"

  CreateShortCut "$DESKTOP\DaTela.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0
  CreateShortCut "$SMPROGRAMS\DaTela.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0

  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "DaTela"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "DaTela"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${APPEXE}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Desinstalar DaTela.exe"'
  WriteRegStr HKCU "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Desinstalar DaTela.exe" /S'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${APPEXE}" /T'
  Sleep 800
  Delete "$DESKTOP\DaTela.lnk"
  Delete "$SMPROGRAMS\DaTela.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DaTela"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.telinha.app"
  DeleteRegKey HKCU "${UNINSTKEY}"
  RMDir /r "$INSTDIR"
SectionEnd
