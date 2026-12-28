; Where the app goes on a Windows computer.

; It is installed for whoever is signed in, which needs no administrator, so the installer does not ask whom it is for: it
; asks only where the app is to go. Installed for the whole computer, every new version would need an administrator as well.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; A folder picked with Browse gets the app's name added on the page itself, so that the page shows where the app will go.
; What the installer adds is the last part of the folder named here, and that is all this folder is for: it is one that
; cannot be, so that nothing is ever made of it. Where the app goes by default is worked out when the installer starts.
; The program that only writes the uninstaller is left as it was.
!ifndef BUILD_UNINSTALLER
  InstallDir "?:\${APP_FILENAME}"
!endif

; A whole drive can be given as well: the app gets a folder of its own there as anywhere else (ownFolder).
AllowRootDirInstall true

; The page that asks where. It is shown here and not by the packer's script (allowToChangeInstallationDirectory): nothing can
; be added to that one, and three things have to be.
;
; There is nothing to go back to. The page before this one, which would ask whom the app is for, is passed over, and going
; back to it ended the installer.
;
; The folder is tried when Install is pressed, while the reader can still pick another. Left to the packer's script, the
; version already installed is taken away first, and only then does the new one fail to be put down, with a message about
; something else.
;
; The folder the app is in is the app's alone: taking the app away empties all of it, and so does every new version before
; it puts its own files there. So the app is never put in a folder that holds other things, a reader's documents say: it
; goes in a folder of its own inside. The packer's script does that only where the chosen folder's name does not hold the
; app's, and a reader's library is by its usual name such a folder.
!macro customPageAfterChangeDir
  !ifdef allowToChangeInstallationDirectory
    !error "build/where.nsh shows the folder page itself: with allowToChangeInstallationDirectory the reader would be asked twice."
  !endif
  !include FileFunc.nsh
  !include StrContains.nsh

  ; Where the app goes, once the folder page has worked it out and tried it. Empty where that page was not shown.
  Var whereTo

  !insertmacro skipPageIfUpdated
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW whereShown
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE whereChosen
  !insertmacro MUI_PAGE_DIRECTORY

  ; For the page on which the files are put down, which comes next.
  !define MUI_PAGE_CUSTOMFUNCTION_PRE whereSettled

  ; What the packer's script does only where the folder can be chosen, it still does: an install by hand makes the
  ; shortcuts anew, since the app may have moved.
  !define allowToChangeInstallationDirectory

  Function whereShown
    Push $0
    GetDlgItem $0 $HWNDPARENT 3
    EnableWindow $0 0
    ShowWindow $0 ${SW_HIDE}
    Pop $0
  FunctionEnd

  ; Install is pressed. $INSTDIR holds the field's text as it was typed, and is given that text again once this is over:
  ; so the folder the app goes in is kept in $whereTo.
  Function whereChosen
    Push $INSTDIR
    ; As typed, it may end in a backslash or a space. The installer takes those off only after this.
    ${Do}
      StrCpy $0 $INSTDIR 1 -1
      ${If} $0 != "\"
      ${AndIf} $0 != " "
        ${ExitDo}
      ${EndIf}
      StrCpy $INSTDIR $INSTDIR -1
    ${Loop}
    Call ownFolder
    Call whereTried
    ${If} $0 != ""
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(^CantWrite)$INSTDIR"
      Pop $INSTDIR
      Abort
    ${EndIf}
    StrCpy $whereTo $INSTDIR
    Pop $INSTDIR
  FunctionEnd

  ; The files are about to be put down, in the folder that was tried. Where the folder page was passed over, the folder is
  ; the one the app is in.
  Function whereSettled
    ${If} $whereTo != ""
      StrCpy $INSTDIR $whereTo
    ${Else}
      Call ownFolder
    ${EndIf}
  FunctionEnd

  ; Turns the folder that was given into the one the app goes in.
  Function ownFolder
    ; Where the app already is, the new one takes its place.
    ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ; A folder whose name does not hold the app's gets one inside that does: the packer's own rule, kept as it is.
      ${StrContains} $0 "${APP_FILENAME}" $INSTDIR
      ${If} $0 == ""
        StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      ${EndIf}
      ${Do}
        ; 1: there are things in the folder. 0: it is empty. -1: there is no such folder yet.
        ${DirState} "$INSTDIR" $0
        ${If} $0 != 1
        ${OrIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
          ${ExitDo}
        ${EndIf}
        StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      ${Loop}
    ${EndIf}
  FunctionEnd

  ; Tries the folder the app is to go in, by what installing begins with: the folder is made and a file put in it. What was
  ; made is taken away again, so that a reader who then picks another folder leaves nothing behind. $0 is empty where it
  ; went well.
  Function whereTried
    Push $1
    Push $2
    ; $1: the nearest folder above that is there already, a drive counting as there. Only what is made below it is taken away.
    StrCpy $1 $INSTDIR
    ${Do}
      StrLen $0 $1
      ${If} $0 <= 2
      ${OrIf} ${FileExists} "$1\*.*"
        ${ExitDo}
      ${EndIf}
      ${GetParent} "$1" $1
    ${Loop}
    ClearErrors
    CreateDirectory "$INSTDIR"
    ${If} ${Errors}
      StrCpy $0 "no"
    ${Else}
      GetTempFileName $0 "$INSTDIR"
      ${If} ${Errors}
        StrCpy $0 "no"
      ${Else}
        Delete "$0"
        StrCpy $0 ""
      ${EndIf}
    ${EndIf}
    StrCpy $2 $INSTDIR
    ${DoUntil} $2 == $1
      RMDir "$2"
      ${GetParent} "$2" $2
    ${Loop}
    Pop $2
    Pop $1
  FunctionEnd
!macroend
