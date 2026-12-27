Unicode true
SetCompressor /SOLID lzma
!include MUI2.nsh
!include x64.nsh
!include WinVer.nsh
Name "Gravador de Tela"
; Com /DCOMPLETO=<pasta com o Electron e o FFmpeg>, leva tudo dentro e nao baixa nada.
!ifdef COMPLETO
  OutFile "saida\Gravador-de-Tela-Completo.exe"
  SetCompressorDictSize 64
!else
  OutFile "saida\Instalar-Gravador-de-Tela.exe"
!endif
!define VERSAO "2.3.0"
VIProductVersion "${VERSAO}.0"
VIAddVersionKey /LANG=1046 "ProductName" "Gravador de Tela"
VIAddVersionKey /LANG=1046 "FileDescription" "Instalador do Gravador de Tela"
VIAddVersionKey /LANG=1046 "FileVersion" "${VERSAO}"
VIAddVersionKey /LANG=1046 "ProductVersion" "${VERSAO}"
VIAddVersionKey /LANG=1046 "LegalCopyright" "Gravador de Tela"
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
!ifdef COMPLETO
  DetailPrint "Copiando o programa..."
  SetOutPath "$INSTDIR"
  File /r /x app.asar /x icone.ico /x LEIA-ME.txt "${COMPLETO}/*"
  FileOpen $0 "$INSTDIR\motor-45.8.2.ok" w
  FileClose $0
  FileOpen $0 "$INSTDIR\envio-9.1.ok" w
  FileClose $0
!else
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
!endif
  SetOutPath "$INSTDIR\resources"
  File "saida\app.asar"
  File "icone.ico"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\Gravador de Tela.lnk" "$INSTDIR\GravadorDeTela.exe" "" "$INSTDIR\resources\icone.ico"
  CreateShortcut "$SMPROGRAMS\Gravador de Tela.lnk" "$INSTDIR\GravadorDeTela.exe" "" "$INSTDIR\resources\icone.ico"
  WriteRegStr HKCU "${REG}" "DisplayName" "Gravador de Tela"
  WriteRegStr HKCU "${REG}" "DisplayIcon" "$INSTDIR\resources\icone.ico"
  WriteRegStr HKCU "${REG}" "DisplayVersion" "${VERSAO}"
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
