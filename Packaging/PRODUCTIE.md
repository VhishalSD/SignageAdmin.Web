# Signage Beheer 1.2.1 op Windows x64 — voorbereiding

## Sleutelbeheer en geverifieerde back-up

De versleutelde PKCS#8-productiesleutel blijft op de ondertekeningscomputer buiten Git en gesynchroniseerde mappen. Alleen een extra met AES-256 versleutelde schijfkopie staat in iCloud Drive. De schijfkopie bevat de versleutelde privésleutel, de publieke sleutel en de twee bestandscontrolesommen. De twee verschillende wachtzinnen staan in afzonderlijke vermeldingen in Apple Wachtwoorden. Bewaar geen wachtzinnen, exportbestanden of sleutelmateriaal in Git, CI, logs of buildartifacts.

De upload is bevestigd. Op de oorspronkelijke Mac is de kopie met gesynchroniseerde wachtzinnen via afgeschermde invoer getest. De bestandscontroles, afgeleide publieke sleutel en handtekening van een willekeurig testbericht zijn geverifieerd. Herstel op een vervangende Mac en herstel van het Apple Account zijn nog niet getest. De cloudopslag en de wachtwoordkluis delen een account. Regel en test een onafhankelijke herstelmogelijkheid voor het account en bij voorkeur ook een afzonderlijke offline back-up.

### Herstel op een vervangende Mac

1. Gebruik een vertrouwde, bijgewerkte Mac met schijfversleuteling. Stop schermdeling en logregistratie. Herstel de toegang tot iCloud Drive en Apple Wachtwoorden. Controleer dat beide vermeldingen beschikbaar zijn. Download de volledige DMG buiten de projectmap.
2. Vergelijk de SHA-256 van de DMG met het apart bewaarde herstelverslag. Stop bij afwijkingen. Werk offline op een lokale kopie. Open de kopie alleen-lezen met `hdiutil attach -readonly <pad-naar-kopie>`. Gebruik voor de schijf de eerste wachtzin en voor de sleutel de tweede. Gebruik afgeschermde invoer zonder klembord of zichtbare wachtwoorden. Als automatisch invullen ontbreekt, stop dan en gebruik een gecontroleerd lokaal hulpmiddel met beveiligde invoervelden. Het tijdelijke testhulpmiddel is na de proef verwijderd.
3. Controleer vanuit de gekoppelde sleutelmap de twee bestanden en vergelijk de afgeleide publieke vingerafdruk met de hieronder vastgelegde waarde. Onderstaande OpenSSL-voorbeelden vereisen een veilige verborgen invoermethode. Gebruik geen wachtzin als opdrachtargument of omgevingsvariabele. Controleer elke afsluitcode.

```sh
O=/opt/homebrew/opt/openssl@3/bin/openssl
shasum -a 256 -c public.sha256
shasum -a 256 -c encrypted.sha256
"$O" pkey -in update-encrypted.pem -pubout -outform DER | shasum -a 256
```

De SHA-256 van de publieke Ed25519-sleutel in SPKI DER is
`7c3500da2db13edf4f11364314e9b00fb0f1e1f5030cb409961e7dbcbb53677d`.
Alleen de base64-weergave van update-public.der hoort in de Actions-variabele
`SIGNAGE_UPDATE_PUBLIC_KEY`. Controleer deze waarde vóór iedere build en de sleutel in resources/app.asar (update-key.json) na afloop. Een ontbrekende sleutel kan updates uitschakelen. Keur zo'n build af. Ed25519 beveiligt de updategoedkeuring en vervangt geen Windows Authenticode-handtekening.

## Controle en tijdelijke goedkeuring vanaf 1.2.1

Een Ed25519-handtekening bevestigt de herkomst van de versie-informatie. De toestemming voor automatische installatie geldt standaard 30 dagen en maximaal 90 dagen. De eindtijd zelf valt buiten de geldigheid. Gebruik een correct gesynchroniseerde systeemklok.

- Bij verlopen, authentieke gegevens blijft de huidige versie werken. Het dashboard toont de laatst ondertekende versie, de vervaldatum en een aparte melding. De app kan de actuele versie dan niet bevestigen. Er volgt na zes uur een nieuwe controle. Eenzelfde melding wordt niet telkens aan de geschiedenis toegevoegd.
- Er is geen maandelijkse ondertekening nodig om een al bijgewerkte 1.2.1 te blijven gebruiken. Oudere of lang uitgeschakelde computers kunnen een verlopen update niet installeren. Voor hen is een nieuwe goedkeuring nodig zodra zij moeten bijwerken. Versie 1.2.0 leest hetzelfde v1-formaat, maar blijft verlopen goedkeuringen als fout melden en probeert het na een uur opnieuw.
- Laat bij hernieuwde goedkeuring de versie en installerbytes gelijk. Genereer een nieuw manifest met een strikt later uitgiftetijdstip, controleer dit en onderteken opnieuw volgens de procedure hieronder. Gebruik bij een gewijzigde installer altijd een hoger versienummer. Wijzig nooit een bestaande ondertekening. Publiceer alleen na afzonderlijke toestemming en controleer daarna het stabiele kanaal.
- De app onthoudt in updates.json per Windows-profiel de hoogste geverifieerde versie, uitgiftetijd, installerhash en vingerafdruk van de metadata. Lagere versies, eerdere uitgiftetijden en conflicterende goedkeuringen worden geweigerd. Verwijder het logboek niet. Een nieuw profiel heeft nog geen eerdere waarnemingen. Het logboek beschermt niet tegen lokale manipulatie of verwijdering.
- Na een netwerkfout volgt na een uur een nieuwe poging. Vlak voor afsluiten haalt de app de goedkeuring opnieuw online op. Ook voor bestanden in de cache blijven de versie-, tijd-, hash-, sessie- en back-upcontroles verplicht. De hersteltool controleert het tijdvak opnieuw vlak voor het starten van NSIS.
- Test met wegwerpsleutels een jaar offline gebruik, geweigerde oude versies, verval na downloaden en vernieuwde goedkeuring. Bevestig dat de app niet beweert actueel te zijn bij verlopen gegevens en dat de installatie pas na nieuwe toestemming kan starten.

## Een toekomstige update goedkeuren

1. Bouw de nieuwe versie met de gecontroleerde productieconfiguratie. Controleer commit, audits, tests, SHA-256, ingepakte publieke sleutel en hersteltool. Archiveer de vorige en nieuwe installer met afzonderlijke controlesommen en bijbehorende hersteltools buiten GitHub. Test eerst in een geïsoleerd Windows-profiel met fictieve gegevens.
2. Werk lokaal buiten Git en buiten gesynchroniseerde mappen in een nieuwe lege map. Gebruik een gecontroleerde kopie van de scripts. Onderstaand voorbeeld gebruikt 1.2.1, een reeds gecontroleerde installer en release-informatie van maximaal 4000 tekens. Vervang de paden. Voer de stappen afzonderlijk uit en stop bij fouten.

```sh
umask 077
K="$HOME/Library/Application Support/Signage Signing/production-v1"
O=/opt/homebrew/opt/openssl@3/bin/openssl
TOOL="/pad/naar/SignageAdmin.Web/Packaging/approve-update.cjs"
EXE="/pad/naar/Signage-Beheer-Setup-1.2.1.exe"
node "$TOOL" prepare 1.2.1 "$EXE" /pad/naar/notities.txt
cat approval.json
"$O" dgst -sha512 -binary "$EXE" | "$O" base64 -A
```

3. Vergelijk sha512, bestandsgrootte, goedkeuring, versie, product (win-x64/stable/v1), tekst en geldigheidsduur van 30 dagen. Onderteken pas na expliciete vrijgave op de iMac zonder netwerkverbinding. Voer de wachtzin uitsluitend in bij de verborgen OpenSSL-prompt. Bewerk approval.json daarna niet.

```sh
"$O" pkeyutl -sign -rawin -inkey "$K/update-encrypted.pem" -in approval.json -out approval.sig
"$O" pkeyutl -verify -rawin -pubin -keyform DER -inkey "$K/update-public.der" -in approval.json -sigfile approval.sig
export SIGNAGE_UPDATE_PUBLIC_KEY="$("$O" base64 -A -in "$K/update-public.der")"
node "$TOOL" seal 1.2.1 "$EXE"
```

4. Alleen bij afzonderlijke publicatieopdracht mogen signage-update.json en Signage-Beheer-Setup-1.2.1.exe samen naar de stabiele GitHub Release v1.2.1. Controleer na publicatie de downloads en handtekening opnieuw. Zonder geldig manifest op de nieuwste stabiele release kan de updatecontrole een fout melden. Gebruik nooit testversies of testsleutels op dit kanaal.
5. Controleer de updategeschiedenis. De app controleert bij starten, elke zes uur en na fouten na een uur. Laat de app in het systeemvak draaien. Installatie vereist een nieuwe online goedkeuring tussen 02.00 en 05.00 lokale tijd en minstens een minuut zonder beheervenster of actieve beheersessie. Controleer back-up, herstart en hervatting van het kantoorscherm.
6. Plan sleutelrotatie met een overgangsversie die de nieuwe publieke sleutel bevat en door de oude sleutel is goedgekeurd. Bij verlies of vermoedelijke diefstal direct publicaties stoppen, distributie blokkeren, getroffen werkplekken isoleren en handmatig een onafhankelijk geverifieerde versie met nieuwe sleutel uitrollen.

## Acceptatie en terugval

- Test bij een actieve beheersessie gelijktijdig het openbare scherm en de lokale speler via `/Beheervoorbeeld/speler` en `/Beheervoorbeeld/speler/`. Beide lokale varianten moeten slides blijven wisselen zonder statusaanvragen. Het openbare scherm toont onderhoud en hervat na afloop de slideshow. Controleer ook dat externe toegang tot de beheerroutes wordt geweigerd.
- Leg de volledige commit-ID, de buildrun en de afzonderlijke SHA-256-waarden van installer en hersteltool buiten Git vast. Controleer dat alle drie historische upgrades en de praktijktests dezelfde installer hebben gebruikt.

- Test een schone installatie van 1.2.1 en upgrades vanaf reeds geïnstalleerde 1.0.0, 1.1.0 en 1.2.0 op afzonderlijke Windows-profielen. Leg hashes van slides en uploads vast. Eis aantoonbare back-up, ongewijzigde inhoud, correcte volgorde en zichtbaarheid, werkende editor, systeemvak, herstart en slideshow op het fysieke iiyama-scherm.
- Registreer een schone installatie van de oorspronkelijke 1.0.0 apart. Er is incidenteel 0xC0000005 gemeld. De oorzaak is niet aangetoond. Bewaar bij herhaling installerhash, tijd, Windows-versie, foutmodule, gebeurtenislog en Windows Error Reporting-gegevens beveiligd. Een mislukte voorinstallatie bewijst geen mislukte upgrade en telt ook niet als geslaagde test. Gebruik een gecontroleerde momentopname van een werkende oude installatie voor een afzonderlijke upgradeproef.
- Simuleer een geblokkeerde upgrade en controleer dat de oude installatie intact blijft. Test gegevensherstel en terugval op een kopie. Vertrouw voor terugval nooit uitsluitend op herinstallatie van 1.0.0. Bewaar een geteste systeemkopie en controleer of de oude versie de gekozen gegevenslocatie en het formaat ondersteunt.
- Stop bij fouten alle schrijfacties en sluit de app volledig. Bewaar de actuele gegevens, uploads, logboeken en %LOCALAPPDATA%\Signage Beheer Backups extern. Controleer installer en SignageGuard.exe met Get-FileHash -Algorithm SHA256 tegen de apart bewaarde waarden. Volg [Onderbreking en herstel](README.md#onderbreking-en-herstel) voor pending, restore.pending en het geverifieerde back-upnummer. Verwijder geen statusbestanden. Herstel met de zelfstandige tool buiten de installatiemap. Gegevensherstel installeert geen oudere software. Zet waar nodig de geteste systeemkopie terug. Controleer opnieuw hashes, start, dashboard en scherm voordat beheer wordt hervat.

## Proefondertekening na herstel

1. Gebruik de gecontroleerde, alleen-lezen gekoppelde sleutelmap van de herstelprocedure. Laat de oorspronkelijke sleutelmap ongemoeid.
2. Controleer het werkpad, de publieke vingerafdruk en beide controlesommen opnieuw. Gebruik een externe versleutelde kopie alleen als deze afzonderlijk is geverifieerd.
3. Onderteken uitsluitend willekeurige testbytes. Gebruik een vertrouwde Mac zonder schermdeling, terminalregistratie of opdrachttracering. Voer de wachtzin alleen in via de verborgen OpenSSL-prompt. Stop bij iedere fout.

```sh
umask 077
O=/opt/homebrew/opt/openssl@3/bin/openssl
T=$(mktemp -d) &&
"$O" rand -out "$T/proef" 64 &&
"$O" pkeyutl -sign -rawin -inkey ./update-encrypted.pem -in "$T/proef" -out "$T/proef.sig" &&
"$O" pkeyutl -verify -rawin -pubin -keyform DER -inkey ./update-public.der -in "$T/proef" -sigfile "$T/proef.sig"
```

4. Accepteer alleen twee geslaagde bestandscontroles, de vastgelegde publieke vingerafdruk en de melding `Signature Verified Successfully`. Registreer datum, schijfkenmerk, vingerafdruk en uitkomst. Bewaar geen wachtzin in het verslag. Bewaar het ontgrendelmiddel voor de schijf en de sleutelwachtzin onafhankelijk van de iMac. Een proef met de inlogsleutelhanger bewijst nog geen herstel na verlies van de Mac. Herhaal de proef met de onafhankelijke kluis op een vertrouwde offline herstelcomputer.

5. Ontkoppel de schijf en verwijder de tijdelijke proefbestanden. Zet pas na succesvolle verificatie de vier sleutelbestanden in een nieuwe afgeschermde lokale map buiten cloudopslag. Kopieer ze hiervoor opnieuw vanaf de geverifieerde kopie. Overschrijf nooit bestaande sleutels.

## Publiceren vanaf de Mac na afzonderlijke vrijgave

1. Controleer vóór ondertekening de volledige commit-ID, de SHA-256 van het Windows-artifact en de beoogde versie. Gebruik de procedure hierboven. Alleen bij succesvolle verificatie én een geslaagde seal mag je verdergaan. Laat de sleutelmap op de offline Mac. Zet uitsluitend de gecontroleerde installer en signage-update.json in een aparte overdrachtsmap.
2. Open in GitHub de goedgekeurde projectrepository en kies Releases → Draft a new release. Kies de expliciet goedgekeurde commit als doel van de nieuwe tag, bijvoorbeeld v1.2.1. Controleer dat de tag naar precies de gebouwde commit verwijst. Stop bij een bestaande afwijkende tag. Upload uitsluitend de twee bestanden met de exacte namen uit stap 4 van de goedkeuringsprocedure. Sla op als concept.
3. Laat een tweede beheerder het concept, de versie, de vrijgave en beide bestandsnamen controleren. Download de twee conceptbestanden in een aparte map en vergelijk beide met de lokaal goedgekeurde bestanden via `cmp`. Beide opdrachten moeten afsluitcode 0 geven.
4. Publiceer pas na toestemming als nieuwste stabiele release. Controleer via de openbare downloadlinks opnieuw beide bestanden en voer de handmatige updatecontrole uit op een gecontroleerde werkplek. Controleer na het installatievenster de back-up, versie, gegevens en slideshow. Bij afwijkingen direct verdere distributie stoppen en de terugvalprocedure volgen. Reeds gedownloade bestanden kunnen op werkplekken aanwezig blijven.

Zie de [OpenSSL-handleiding](https://docs.openssl.org/3.5/man1/openssl-pkeyutl/) en [GitHub-handleiding voor releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).
