!macro customUnInstall
  ${ifNot} ${isUpdated}
    IfSilent avid_done
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Remove Avid settings, downloaded runtimes, and dictionary from your Windows profile? Choose No to keep them. Models on a separate drive will be kept." IDNO avid_done
    RMDir /r "$APPDATA\WritingAssistant"
    avid_done:
  ${endIf}
!macroend
