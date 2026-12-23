# notely-secure-window

Turns Android's `FLAG_SECURE` on and off, so passphrase and restore screens stay out of screenshots, screen recordings and the recent-apps preview (SECURITY.md section 7).

`expo-screen-capture` was tried first. On Android 14+ it also registers a screenshot detector at start-up, which needs `DETECT_SCREEN_CAPTURE`, and it declares `READ_MEDIA_IMAGES`. Neither is on the permission allowlist and the app crashes without the first, so this module replaces it.
