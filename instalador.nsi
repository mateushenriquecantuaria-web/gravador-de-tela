Unicode true
SetCompressor /SOLID lzma
!include MUI2.nsh
!include x64.nsh
!include WinVer.nsh
Name "Gravador de Tela"
OutFile "saida\Instalar-Gravador-de-Tela.exe"
InstallDir "$LOCALAPPDATA\Programs\GravadorDeTela"
RequestExecutionLevel user
!define MUI_ICON "icone.ico"
!define MUI_UNICON "icone.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\GravadorDeTela.exe"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"
!define REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\GravadorDeTela"
Section
  SetOutPath "$INSTDIR"
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Este programa precisa do Windows 10 ou 11 de 64 bits."
    Abort
  ${EndIf}
  aberto:
  ${If} ${FileExists} "$INSTDIR\GravadorDeTela.exe"
    ClearErrors
    FileOpen $0 "$INSTDIR\GravadorDeTela.exe" a
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL "Feche o Gravador de Tela e clique em Repetir." IDRETRY aberto
      Abort
    ${EndIf}
    FileClose $0
  ${EndIf}
  InitPluginsDir
  File "/oname=$PLUGINSDIR\baixar.bat" "baixar.bat"
  DetailPrint "Baixando os componentes. Acompanhe na janela preta."
  ${DisableX64FSRedirection}
  ExecWait '"$SYSDIR\cmd.exe" /c ""$PLUGINSDIR\baixar.bat" "$INSTDIR""' $0
  ${EnableX64FSRedirection}
  ${If} $0 == 0
  ${AndIfNot} ${FileExists} "$INSTDIR\GravadorDeTela.exe"
    StrCpy $0 6
  ${EndIf}
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Nao consegui baixar os componentes (erro $0). Confira a internet e abra o instalador de novo."
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR\resources"
  File "saida\app.asar"
  File "icone.ico"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\Gravador de Tela.lnk" "$INSTDIR\GravadorDeTela.exe" "" "$INSTDIR\resources\icone.ico"
  CreateShortcut "$SMPROGRAMS\Gravador de Tela.lnk" "$INSTDIR\GravadorDeTela.exe" "" "$INSTDIR\resources\icone.ico"
  WriteRegStr HKCU "${REG}" "DisplayName" "Gravador de Tela"
  WriteRegStr HKCU "${REG}" "DisplayIcon" "$INSTDIR\resources\icone.ico"
  WriteRegStr HKCU "${REG}" "DisplayVersion" "1.2.0"
  WriteRegStr HKCU "${REG}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
SectionEnd
Section Uninstall
  Delete "$DESKTOP\Gravador de Tela.lnk"
  Delete "$SMPROGRAMS\Gravador de Tela.lnk"
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\*.*"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${REG}"
SectionEnd
