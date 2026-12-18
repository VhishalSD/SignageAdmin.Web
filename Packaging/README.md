# Windows x64 met NSIS

Gebruik een native Windows x64-machine met .NET SDK 10.0.405, Node.js 24 LTS x64
en npm 11. Kies een korte projectmap om de Windows-padlengte te beperken.
De build heeft netwerktoegang nodig voor NuGet, npm-audits en Electron-downloads.

Voer in de projectmap `node Packaging/windows-x64.cjs` uit. Het script maakt
een schone kopie onder `bin/nsis-*/` zonder lokale slides of uploads.
Na controle van het pakket toont het script het volledige pad en de SHA-256
van `bin/nsis-*/bin/installer/Signage Beheer-Setup-1.2.0.exe`.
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
