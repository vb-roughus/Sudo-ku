# Sudo-ku

Sudoku für Android. Die Schwierigkeit steigt von selbst, lässt sich aber jederzeit von Hand
einstellen, und ein zuschaltbarer Übungsmodus zeigt sofort, ob ein Eintrag stimmt.

Die App braucht keine Berechtigungen und kein Internet. Sie läuft ab Android 8.0.

## Was die App kann

- **Zehn Stufen**, von «Einsteiger» bis «Teuflisch». Nach jedem gelösten Rätsel geht es eine
  Stufe höher. Im Dialog «Neues Spiel» (oder per Tipp auf die Stufe oben im Etikett) wählst du
  die Stufe selbst und schaltest das automatische Steigern ein oder aus.
- **Übungsmodus**: per Schalter unter dem Feld, jederzeit während des Spiels. Solange er an
  ist, sind richtige Einträge grün und falsche rot hinterlegt, zusätzlich mit Haken und Kreuz
  in der Ecke.
- **Feld zuerst oder Ziffer zuerst**: Üblicherweise tippst du ein Feld an und dann die Ziffer.
  Mit dem Schalter «Ziffer zuerst» geht es umgekehrt: Ziffer wählen, dann nacheinander alle
  Felder antippen, in die sie gehört. Ein zweiter Tipp auf ein Feld nimmt sie wieder weg, ein
  zweiter Tipp auf die Ziffer legt sie aus der Hand. Der Radiergummi funktioniert dann genauso.
- **Tippgefühl**: Beim Eintragen einer Ziffer oder Notiz gibt es ein leichtes haptisches
  Feedback. Es nutzt das Berührungs-Feedback von Android und bleibt still, wenn dieses in den
  Systemeinstellungen ausgeschaltet ist.
- **Notizen** (Bleistift) mit automatischem Aufräumen, **Rückgängig**, **Radieren**, Stoppuhr.
- Der Spielstand bleibt erhalten, auch wenn die App geschlossen wird.
- Helles und dunkles Design folgen dem System; Hoch- und Querformat.

### Die Stufen

Jedes Rätsel hat genau eine Lösung. Die Stufe ergibt sich nicht nur aus der Zahl der Vorgaben,
sondern daraus, welche Lösungstechnik das Rätsel mindestens verlangt.

| Stufe | Name        | Vorgaben | Verlangt                                        |
| ----: | ----------- | -------: | ----------------------------------------------- |
|     1 | Einsteiger  |       50 | einfaches Absuchen (versteckte Einer)           |
|     2 | Sehr leicht |       45 | einfaches Absuchen                              |
|     3 | Leicht      |       40 | einfaches Absuchen                              |
|     4 | Locker      |       36 | einfaches Absuchen                              |
|     5 | Mittel      |       32 | höchstens nackte Einer                          |
|     6 | Knifflig    |       28 | nackte Einer                                    |
|     7 | Schwer      |    22–27 | Block-Linien-Logik (Locked Candidates)          |
|     8 | Sehr schwer |    22–27 | Paare und Drillinge                             |
|     9 | Experte     |    22–27 | X-Wing, XY-Wing, Schwertfisch oder Vierlinge    |
|    10 | Teuflisch   |    22–27 | mehr als die Standardtechniken                  |

## Installieren

1. `Sudo-ku.apk` aufs Handy laden und antippen.
2. Android fragt beim ersten Mal, ob die App, mit der du die Datei öffnest (Browser,
   Dateimanager), Apps installieren darf. Das einmal erlauben.

Jeder Push baut die APK neu: unter **Actions → APK bauen** liegt sie als Artefakt
`Sudo-ku-apk`. Ein Tag wie `v1.0.1` legt zusätzlich ein Release mit der APK an.

Neuere Versionen lassen sich einfach über die alte installieren, der Spielstand bleibt.

## Selber bauen

Voraussetzungen: JDK 17 oder neuer und das Android-SDK (Plattform 35).

```sh
./gradlew assembleRelease
# → app/build/outputs/apk/release/app-release.apk
```

### Zur Signatur

`app/sideload.keystore` liegt mit bekanntem Passwort im Repo. Das ist Absicht: So trägt jede
gebaute APK dieselbe Signatur und kann die vorherige ersetzen. Der Schlüssel schützt nichts und
ist nur für direkt installierte APKs gedacht. Für eine Veröffentlichung im Play Store braucht
es einen eigenen, geheimen Schlüssel.

## Entwickeln

Die App ist eine schlanke native Hülle (`MainActivity.java`) um eine WebView. Das Spiel selbst
ist HTML, CSS und JavaScript ohne Abhängigkeiten und ohne Build-Schritt:

```
app/src/main/
├── java/…/MainActivity.java   native Hülle: WebView, Systemleisten, Spielstand, Haptik
├── res/                        Icon, Farben, helles/dunkles Theme
└── assets/www/
    ├── index.html
    ├── css/style.css           Gestaltung (Schulheft hell, Schiefertafel dunkel)
    ├── js/sudoku.js            Engine: Löser, Bewertung, Generator
    ├── js/app.js               Oberfläche und Spielablauf
    └── fonts/                  Barlow und Kalam (SIL Open Font License)
```

Die Oberfläche lässt sich ohne Android direkt im Browser ansehen:

```sh
npm start        # http://localhost:8080
npm test         # Tests der Engine (Node 22 oder neuer)
```

Tastatur im Browser: Pfeiltasten bewegen die Auswahl, `1`–`9` tragen ein, `0`/`Entf` radiert,
`N` schaltet Notizen, `U` oder `Strg+Z` macht rückgängig, `P` schaltet den Übungsmodus.
