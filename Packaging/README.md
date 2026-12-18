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
