; Leaf Book Library: lets File Explorer offer Leaf for the books it reads ("Open with", and Settings > Apps > Default apps), and opens the book that was double-clicked.
; Leaf is only REGISTERED as a program that can open them. It is never made the default: the default value of ".pdf" and the person's own choice (UserChoice) are not touched,
; so a double-click opens Leaf only for the formats the person has set Leaf for. The uninstaller takes everything written here away again.
; (electron-builder's own "fileAssociations" setting is not used on purpose: it writes the default value of every extension.)
; The formats are the ones main.cjs reads (its "supported" list); tests/open-files.test.mjs keeps the two the same.
!ifndef LEAF_CLASSES
  !define LEAF_CLASSES "Software\Classes"
!endif
!ifndef LEAF_VENDOR_KEY
  !define LEAF_VENDOR_KEY "Software\LeafBookLibrary"
!endif
!ifndef LEAF_REGISTERED_APPS
  !define LEAF_REGISTERED_APPS "Software\RegisteredApplications"
!endif
!define LEAF_PROGID "LeafBookLibrary.Book"

!macro leafEachBookType MACRO
  !insertmacro ${MACRO} "epub"
  !insertmacro ${MACRO} "kepub"
  !insertmacro ${MACRO} "mobi"
  !insertmacro ${MACRO} "azw3"
  !insertmacro ${MACRO} "azw"
  !insertmacro ${MACRO} "fb2"
  !insertmacro ${MACRO} "pdf"
  !insertmacro ${MACRO} "cbr"
  !insertmacro ${MACRO} "cbz"
  !insertmacro ${MACRO} "zip"
  !insertmacro ${MACRO} "rar"
  !insertmacro ${MACRO} "rar5"
  !insertmacro ${MACRO} "7z"
  !insertmacro ${MACRO} "jpg"
  !insertmacro ${MACRO} "jpeg"
  !insertmacro ${MACRO} "png"
  !insertmacro ${MACRO} "gif"
  !insertmacro ${MACRO} "webp"
  !insertmacro ${MACRO} "bmp"
  !insertmacro ${MACRO} "avif"
  !insertmacro ${MACRO} "m4b"
  !insertmacro ${MACRO} "mp3"
  !insertmacro ${MACRO} "m4a"
  !insertmacro ${MACRO} "opus"
  !insertmacro ${MACRO} "ogg"
  !insertmacro ${MACRO} "flac"
!macroend

!macro leafBookType EXT
  WriteRegNone SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}\OpenWithProgids" "${LEAF_PROGID}"
  WriteRegStr SHELL_CONTEXT "${LEAF_VENDOR_KEY}\Capabilities\FileAssociations" ".${EXT}" "${LEAF_PROGID}"
  WriteRegStr SHELL_CONTEXT "${LEAF_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".${EXT}" ""
!macroend

!macro leafBookTypeRemove EXT
  DeleteRegValue SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}\OpenWithProgids" "${LEAF_PROGID}"
  ; the keys this made go too, but never one that has anything of another program in it (a value, even the default one, or a subkey). NSIS's "DeleteRegKey /ifempty"
  ; looks at subkeys only and would take a key that has values, so the key is looked at here.
  Push $0
  Push $1
  ClearErrors
  EnumRegValue $0 SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}\OpenWithProgids" 0
  ${If} ${Errors}
    EnumRegKey $1 SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}\OpenWithProgids" 0
    ${If} $1 == ""
      DeleteRegKey SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}\OpenWithProgids"
    ${EndIf}
  ${EndIf}
  ClearErrors
  EnumRegValue $0 SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}" 0
  ${If} ${Errors}
    EnumRegKey $1 SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}" 0
    ${If} $1 == ""
      DeleteRegKey SHELL_CONTEXT "${LEAF_CLASSES}\.${EXT}"
    ${EndIf}
  ${EndIf}
  ClearErrors
  Pop $1
  Pop $0
!macroend

!macro leafRegisterBookTypes
  ; the program (the "Open with" list finds it by its file name)
  WriteRegStr SHELL_CONTEXT "${LEAF_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "Leaf Book Library"
  WriteRegStr SHELL_CONTEXT "${LEAF_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"`
  ; what a book is when Leaf opens it: the command Explorer runs for a double-click
  WriteRegStr SHELL_CONTEXT "${LEAF_CLASSES}\${LEAF_PROGID}" "" "Book (Leaf Book Library)"
  WriteRegStr SHELL_CONTEXT "${LEAF_CLASSES}\${LEAF_PROGID}\DefaultIcon" "" `$INSTDIR\${APP_EXECUTABLE_FILENAME},0`
  WriteRegStr SHELL_CONTEXT "${LEAF_CLASSES}\${LEAF_PROGID}\shell\open\command" "" `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"`
  ; Settings > Apps > Default apps
  WriteRegStr SHELL_CONTEXT "${LEAF_VENDOR_KEY}\Capabilities" "ApplicationName" "Leaf Book Library"
  WriteRegStr SHELL_CONTEXT "${LEAF_VENDOR_KEY}\Capabilities" "ApplicationDescription" "Read PDF, EPUB, MOBI, FB2 and comic books, and listen to audiobooks, from your own library."
  WriteRegStr SHELL_CONTEXT "${LEAF_REGISTERED_APPS}" "Leaf Book Library" "${LEAF_VENDOR_KEY}\Capabilities"
  !insertmacro leafEachBookType leafBookType
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

!macro leafUnregisterBookTypes
  !insertmacro leafEachBookType leafBookTypeRemove
  DeleteRegKey SHELL_CONTEXT "${LEAF_CLASSES}\${LEAF_PROGID}"
  DeleteRegKey SHELL_CONTEXT "${LEAF_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegValue SHELL_CONTEXT "${LEAF_REGISTERED_APPS}" "Leaf Book Library"
  DeleteRegKey SHELL_CONTEXT "${LEAF_VENDOR_KEY}"
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

; electron-builder runs these two from the install and uninstall sections. A new version installed over an old one removes the old one first ("updated"): the entries stay
; then (and are written again), so a person's choice of Leaf as the default is never interrupted.
!macro customInstall
  ; Installing for all users over a per-user install: electron-builder removes the per-user install as an "updated" one (which keeps these entries, see below), and entries
  ; left under the current user would win over the new ones and point at the program that is gone. So they are taken away first.
  ${if} $installMode == "all"
    SetShellVarContext current
    !insertmacro leafUnregisterBookTypes
    SetShellVarContext all
  ${endIf}
  !insertmacro leafRegisterBookTypes
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro leafUnregisterBookTypes
  ${endIf}
!macroend
