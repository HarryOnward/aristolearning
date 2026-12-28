!include "where.nsh"

; The installer keeps a copy of itself, from which the next version could be pieced together. That version is packed without
; the speech model and gains nothing from it, and with it the copy takes some 300 MB.
!macro customInstall
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
!macroend
