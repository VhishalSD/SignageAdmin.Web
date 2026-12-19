# Windows x64 met NSIS

Gebruik een native Windows x64-machine met .NET SDK 10.0.405, Node.js 24 LTS x64
en npm 11. Kies een korte projectmap om de Windows-padlengte te beperken.
De build heeft netwerktoegang nodig voor NuGet, npm-audits en Electron-downloads.

Voer in de projectmap `node Packaging/windows-x64.cjs` uit. Het script maakt
een schone kopie onder `bin/nsis-*/` zonder lokale slides of uploads.
Na controle van het pakket toont het script het volledige pad en de SHA-256
van `bin/nsis-*/bin/installer/Signage Beheer-Setup-1.2.1.exe`.
Er wordt niets geïnstalleerd of gepubliceerd naar een externe dienst.

## Afhankelijkheden bijwerken

- De twee npm-lockbestanden horen bij verschillende mappen. ElectronNET.Core
  genereert de manifesten opnieuw. De MSBuild-taken in SignageAdmin.Web.csproj
  laten prepare.cjs de host en de verpakkingstools afzonderlijk installeren.
  De productiemap gebruikt alleen runtimepakketten.
- Controleer bij een update eerst of ElectronNET.Core de nieuwe bestands-API
  van image-size al gebruikt. Verwijder dan de overeenkomstige omzetting.
  Een onbekende hosttemplate moet handmatig beoordeeld worden.
- Herbeoordeel de overrides bij elke update van electron-updater en
  electron-builder. Enkele versies vallen buiten de opgegeven versiebereiken.
  De ingestelde Windows-doelconfiguratie is NSIS x64. Squirrel wordt niet gebruikt.
- Werk na een versieaanpassing in een wegwerpkopie de gegenereerde manifesten
  bij volgens prepare.cjs. Draai per map `npm install --package-lock-only --ignore-scripts`,
  controleer de wijzigingen en kopieer de package-lock.json naar host.lock
  respectievelijk tools.lock. Herhaal de schone build en de audits.
  Vernieuw packages.lock.json bij NuGet-updates met `dotnet restore --use-lock-file --force-evaluate`.
- Controleer op Windows een schone installatie en een upgrade vanaf 1.1.0 in
  een testprofiel. Controleer bestaande slides en uploads, de systeemvakknop,
  tweede start, afsluiten, onderhoudsmodus, LAN-weergave en gegevensbehoud
  bij verwijderen. Controleer ook de digitale handtekening vóór distributie.

## Gegevensbescherming bij Windows-upgrades

Sluit Signage Beheer volledig af via het systeemvak. Gebruik hetzelfde Windows-account
als bij de oorspronkelijke installatie. De installer ondersteunt de standaardopslag per
gebruiker. Installaties voor alle gebruikers en gedetecteerde afwijkende opslaginstellingen
vereisen handmatige beoordeling. Installeer nooit in de gegevensmap of back-upmap.

Na npm ci controleert guard.cjs drie NSIS-templates op SHA-256 en voegt de controle
toe aan de tijdelijke installSection.nsh. Controleer bij een pakketupdate eerst de
volgorde van uitschakelen, verwijderen, uitpakken en starten voordat de hashes worden
gewijzigd. Dezelfde controles gelden bij /S en --updated. Laat een toekomstige updater
deze NSIS-installer uitvoeren onder het gebruikersaccount, de app volledig afsluiten
en bij een fout stoppen. Vervang geen installatiebestanden rechtstreeks.

De installer onderzoekt data en uploads in de gebruikersmap en in wwwroot en
resources/bin/wwwroot onder de gekozen en geregistreerde installatiepaden. Afwijkende
bestandsinhoud, een ontbrekende lokale upload, onleesbare gegevens of een bestaande
installatie zonder vindbare gegevens blokkeren de upgrade. Ook een geldige lege
slidelijst telt als gegevens. Bestanden worden byte voor byte vergeleken via SHA-256.
Een lege doelmap kan vanuit een geldige bron worden gevuld. De bron blijft beschikbaar
tot NSIS de oude installatie verwijdert. Bij een schone installatie zonder gegevens
wordt alleen de status fresh vastgelegd.

## Onderbreking en herstel

1. Sluit de app en controleer of SignageAdmin.Web is gestopt. Start geen tweede
   installer. Bewaar ook een externe kopie van de back-ups en de huidige opslag.
2. Open via Verkenner `%LOCALAPPDATA%\Signage Beheer Backups`. Iedere volledige
   snapshot heeft een eigen map met 32 hexadecimale tekens, manifest.json met
   bronlocatie, UTC-tijd en bestandshashes, en verified.sha256. De controlesom is
   een integriteitscontrole, geen digitale handtekening. Gebruik alleen vertrouwde kopieën.
3. Bij een onderbroken upgrade met pending voert u dezelfde installer opnieuw uit.
   De eerdere kopie wordt opnieuw gecontroleerd. De backend blijft tijdens de
   onderbreking geblokkeerd. Raadpleeg bij fouten de nieuwste *.error.txt.
   Verwijder statusbestanden niet handmatig. Een *.completed-bestand bevestigt
   de gegevenscontrole na installatie, niet dat de applicatie al is gestart.
4. Bij conflicten vergelijkt u de bronpaden, de inhoud van slides.json en de media
   van beide kopieën. Bewaar beide. Laat de beheerder de leidende dataset kiezen.
   Plaats een afwijkende oude bron pas na verificatie van de kopie buiten de
   installatieboom en probeer opnieuw. Er wordt nooit automatisch samengevoegd.
5. Gebruik voor herstel de tool uit resources\bin van de nieuwe installatie of het
   afzonderlijke GitHub Actions-herstelartifact van dezelfde vertrouwde build.
   Controleer bij het artifact eerst de SHA-256 met Get-FileHash. Open PowerShell
   in de map met SignageGuard.exe. Vul het gekozen mapnummer in.

```powershell
$id = Read-Host 'Back-upnummer (32 hexadecimale tekens)'
.\SignageGuard.exe restore $id --confirm
if ($LASTEXITCODE -ne 0) { throw 'Herstel gestopt. Controleer de foutmelding.' }
```

6. Het hersteldoel is altijd `%LOCALAPPDATA%\Signage Beheer`. De tool valideert
   de gekozen kopie en bewaart de huidige gegevens opnieuw voordat de mappen worden
   gewisseld. De oude map blijft als *.restore.previous beschikbaar. Bij onderbreking
   van de mapwisseling herhaalt u herstel met het nummer uit restore.pending.
   Gebruik nooit *.partial, *.restore of *.previous als herstelnummer.
7. Controleer na herstel de slides, volgorde en uploads. Herstel van gegevens
   installeert geen oudere software. Voor terugval is ook de oorspronkelijke,
   gecontroleerde installer nodig. Test een terugval eerst in een apart testprofiel.
   Verwijder geen back-ups voordat de installatie en gegevens zijn geaccepteerd.

## Tests

`dotnet run --project Packaging/Tests -c Release` gebruikt uitsluitend tijdelijke
fictieve gegevens. De Windows-workflow test daarnaast op een schone GitHub-runner
een echte stille installatie en herinstallatie met de nieuwe installer, een conflict,
ongeldige JSON, migratie en herstel. De tests vervangen geen interactieve acceptatie
en upgrades vanaf de echte 1.0.0- en 1.1.0-installers.

## Software-updates voor Windows x64

De eerste installatie moet via een vertrouwd kanaal worden verkregen en gecontroleerd.
De updatefunctie vertrouwt op de ingebouwde publieke sleutel, de lokale applicatie
en het Windows-account. Zij geeft geen Windows-uitgeverscertificaat en beschermt
niet tegen vervanging van de geïnstalleerde applicatie door een lokale aanvaller.

### Sleutelbeheer en goedkeuring

1. Laat een bevoegde beheerder een Ed25519-sleutelpaar maken op een afzonderlijk
   ondertekeningssysteem. Bewaar de privésleutel en herstelkopie uitsluitend daar.
   Exporteer de publieke sleutel als SPKI DER in base64 op één regel. Controleer
   de vingerafdruk onafhankelijk en stel de publieke waarde vóór de eerste build
   in als GitHub Actions-repositoryvariabele `SIGNAGE_UPDATE_PUBLIC_KEY` of als
   gelijknamige lokale buildvariabele. Bescherm wijzigingsrechten op de build en
   variabele. Zonder sleutel is installatie via de updater uitgeschakeld. Een
   ongeldige sleutel breekt de build af. Gebruik aparte sleutels voor tests.
2. Bouw via de bestaande procedure. Controleer de SHA-256 van het Windows-artifact,
   productnaam en bestandsversie en voer alle Windows-acceptatietests uit. Bewaar
   de vorige gecontroleerde installer en bijbehorende controlesom apart. Werk
   voor de volgende stappen in een lege map buiten het project. De versie hieronder
   is fictief. Gebruik nooit testbestanden voor een openbare release.
3. Maak met `node <project>/Packaging/approve-update.cjs prepare 1.2.91 <installer.exe> <tekstbestand>`
   een leesbaar approval.json. Controleer versie, product, tekst, bestandsgrootte,
   SHA-512 en geldigheidsduur van 30 dagen. Teken uitsluitend na goedkeuring de
   exacte bytes van dit bestand met Ed25519. Sla de ruwe 64 bytes op als approval.sig.
   Bijvoorbeeld met OpenSSL 3 op het offline systeem via
   `openssl pkeyutl -sign -rawin -inkey <sleutelpad> -in approval.json -out approval.sig`.
4. Gebruik dezelfde publieke variabele en voer
   `node <project>/Packaging/approve-update.cjs seal 1.2.91 <installer.exe>` uit.
   Dit controleert de handtekening en het bestand nogmaals. Bij een later
   geautoriseerde stabiele GitHub Release met tag `v1.2.91` horen exact de assets
   `signage-update.json` en `Signage-Beheer-Setup-1.2.91.exe`. De naam van het
   downloadbestand bevat streepjes. De bestandsbytes moeten gelijk blijven.
   De build publiceert niets. Het openbare kanaal gebruikt uitsluitend
   VhishalSD/SignageAdmin.Web en de laatste stabiele release.
5. Vernieuw de goedkeuring vóór het verstrijken als oudere installaties nog
   moeten kunnen bijwerken. Een ondertekend manifest kan tot de vervaldatum
   opnieuw aangeboden worden. De client weigert dezelfde en oudere versies.
   Voor sleutelrotatie moet een met de oude sleutel goedgekeurde overgangsversie
   de nieuwe publieke sleutel bevatten. Bij vermoeden van sleutelverlies of
   compromittering is een nieuwe, onafhankelijk geverifieerde installatie vereist.

### Planning en herstel

De Windows-host controleert bij starten en elke zes uur, na fouten na een uur.
Vanaf 1.2.1 is een verlopen goedkeuring een aparte status met de normale
controleperiode. De app installeert dan ook geen eerder opgehaalde bestanden.
Zie [de productieprocedure](PRODUCTIE.md#controle-en-tijdelijke-goedkeuring-vanaf-121)
voor hernieuwde goedkeuring, versiecontrole en herstel na lange afwezigheid.
De planning gebruikt de lokale Windows-klok. Laat de app actief in het systeemvak.
Tussen 02.00 en 05.00 uur volgt na minstens een minuut zonder beheervenster of
actieve sessie een nieuwe online goedkeuringscontrole. De server blokkeert nieuwe
schrijfacties bij de laatste reservering. De hulpapp houdt de geverifieerde
installer vergrendeld. De stille NSIS-installatie gebruikt de gewone back-up-
en migratiecontroles. De herstart opent alleen het systeemvak. Het bestaande
kantoorscherm blijft de slidelijst opvragen en hervat zodra de backend terug is.

Bij een download- of verificatiefout blijft de toepassing draaien. Na een
mislukte installatie probeert de hulpapp de aanwezige toepassing te hervatten
als de opslag vrijgegeven is. Een onbevestigde versie wordt geblokkeerd.
Bekijk de updategeschiedenis en de foutbestanden onder Signage Beheer Backups.
Bij een onderbroken migratie of ontbrekende installatie volgt geen blinde
overschrijving. Gebruik de gecontroleerde herstelstappen hierboven, inclusief
verificatie van de juiste back-up en de bewaarde installer. Herstel een
geblokkeerde versie alleen handmatig na onderzoek of gebruik een nieuwere
goedgekeurde versie. Bewaar de map met back-ups en het updatejournaal.

### Validatie buiten productie

De productiebouw voert `Packaging/Tests/updates.cjs` uit met electron-updater,
tijdelijke Ed25519-sleutels en fictieve versies. Controleer daarnaast op een
wegwerp-Windowsprofiel twee afzonderlijke builds met een afzonderlijke testsleutel
en gesimuleerde GitHub-antwoorden in een testharnas. Test een open beheervenster,
nieuwe sessie tijdens goedkeuring, beschadigde download, netwerkuitval, geweigerde
back-up, onderbroken installatie, herstel en herstart met actieve slideshow.
Controleer hashes van fictieve uploads en slides vóór en na elke stap en bevestig
dat afsluiten via het systeemvak buiten het venster geen installatie start.

### Geautomatiseerde Windows-updateproef

De workflow `update-cycle.yml` start alleen bij een push naar
`migration/dotnet10-electron-core`. De proef vereist een schone GitHub-hosted
Windows x64-runner en weigert een bestaand installatie-, gegevens- of back-uppad.
Twee wegwerpkopieën doorlopen de gewone Windows-build met alle audits en
integriteitscontroles. De kopieën bevatten versie 1.2.90 en 1.2.91 en een lokale
HTTP-testbron op 127.0.0.1 met dezelfde paden als GitHub Releases. De echte
GitHub-dienst, TLS en redirects worden hiermee niet getest. De toepassingscode
heeft geen instelbare testbron. De privésleutel bestaat alleen in het geheugen
van de test. De testinstallers worden niet als artifact gepubliceerd.

De proef controleert een geweigerde NSIS-upgrade, een valse handtekening,
een gewijzigd bestand en een geldige download. De tijdelijke runner wisselt
van tijdzone zodat dezelfde kantoorurencontrole overdag en 's nachts wordt
getest. De proef laat de wachttijd en sessiecontrole intact. Na de automatische
upgrade vergelijkt de test de originele bestanden met de back-up en de actieve
opslag. Het kantoorscherm blijft open tijdens de herstart. Tot slot wijzigt de
proef een fictieve upload en herstelt deze met SignageGuard. De uitgangstijdzone
wordt teruggezet bij het afsluiten van de proef.

Controleer in het artifact de buildlogs, events.jsonl, summary.json, de
updategeschiedenis en de screenshots van de uitgevoerde stappen. Als een stap
mislukt, geeft het log de laatst uitgevoerde controle aan. Een groene lokale
browsertest vervangt de daadwerkelijke Windows-proef niet.
