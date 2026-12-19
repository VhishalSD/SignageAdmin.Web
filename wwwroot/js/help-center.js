/* Tutorials run against temporary DOM data. No production mutation is sent. */
(() => {
    const $ = id => document.getElementById(id);
    if (!$('helpCenter')) return;
    const dashboard = window.SignageDashboard;
    const form = $('slideEditorForm');
    const key = 'signage.help.v1';
    let progress = {};
    try { progress = JSON.parse(localStorage.getItem(key) || '{}'); if (!progress || typeof progress !== 'object' || Array.isArray(progress)) progress = {}; } catch { progress = {}; }
    let active = null, snapshot = null, stepIndex = 0, practiced = new Set(), skipped = new Set();
    let demo = [], lastAction = '', positioning = false, focusBefore = null, docked = false;
    const tutorials = [
        {id:'intro', icon:'grid', title:'Wegwijs in het dashboard', description:'Ontdek je werkruimte, je slides en de hulp die altijd klaarstaat.', minutes:2, steps:[
            {target:'.main-navigation', title:'Navigatie', text:'Via deze navigatie ga je naar het overzicht, je slides, het beheervoorbeeld en het kantoorscherm, Software-updates en dit helpcentrum.', example:'Overzicht → Slides beheren → Beheervoorbeeld → Openbaar kantoorscherm → Software-updates → Help', view:'overview'},
            {target:'#overviewStats', title:'In één oogopslag bijgepraat', text:'Hier zie je hoeveel slides je hebt, hoeveel er actief zijn en hoe lang één volledige ronde duurt.', example:'Een slide van 10 sec + een slide van 15 sec = een ronde van 25 sec.', view:'overview'},
            {target:'#slideFilters', title:'Vind snel wat je zoekt', text:'Probeer “Oefenpand” in het zoekveld. Gebruik het bedrijfsfilter om alleen het aanbod van één bedrijf te zien.', example:'Zoeken: Oefenpand · Bedrijf: Reliplan', action:'search', view:'slides'},
            {target:'#statusTabs', title:'Actief of bewaard voor later', text:'Klik op Inactief om slides te vinden die nog niet op het scherm staan. Alle slides toont de complete volgorde.', example:'Actief = zichtbaar op het scherm\nInactief = bewaard, maar verborgen', action:'tab'},
            {target:'#addSlide', title:'Toevoegen wanneer jij dat wilt', text:'Met Slide toevoegen open je de editor. Je kiest eerst de soort slide en vult daarna de passende velden in.', example:'Je overzicht blijft de startpagina. De editor opent alleen bij toevoegen of bewerken.'},
            {target:'[data-nav="help"]', title:'Hulp blijft dichtbij', text:'Kies hier een andere tutorial. Het vraagteken bij ieder invoerveld geeft uitleg op de plek waar je werkt.', example:'Pauzeren bewaart je stap. Hervatten brengt je terug. Je oefenslides worden nooit opgeslagen.'}
        ]},
        {id:'create',icon:'plus',title:'Een pand toevoegen',description:'Maak een Reliplan-slide en oefen met de belangrijkste velden.',minutes:3,steps:[
            {target:'#typeSelect',title:'Begin met een pand',text:'Kies Pand. Dit is de soort slide voor het aanbod van Reliplan en Vastgoed Experts.',example:'Soort slide: Pand',editor:'pand'},
            {target:'#bedrijfSelect',title:'Kies het bedrijf',text:'Kies Reliplan. De editor laat de velden zien die bij dit bedrijf horen.',example:'Reliplan → extra beschrijvende tekst\nVastgoed Experts → energielabel',field:'Bedrijf',value:'Reliplan'},
            {target:'#titelInput',title:'Geef je pand een adres',text:'Vul zelf een oefenadres in. De andere verplichte velden hebben we alvast met voorbeeldgegevens gevuld.',example:'Bijvoorbeeld: Voorbeeldstraat 12',field:'Titel'},
            {target:'#extraWrapper',title:'Vertel iets over het pand',text:'Bij Reliplan kun je extra tekst toevoegen. Houd de tekst kort zodat bezoekers deze op het scherm kunnen lezen.',example:'Lichte kantoorruimte met een eigen entree.'},
            {target:'#afbeeldingWrapper',title:'Koppel de juiste afbeelding',text:'Bij een echt pand plak je hier een directe afbeeldingslink of vul je een bestaand bestandspad in. Rechts controleer je de gekozen afbeelding.',example:'Bijvoorbeeld: https://jouwwebsite.nl/pand.jpg\nEen ontbrekende afbeelding krijgt een controlekaart.'},
            {target:'#editorActions',title:'Sla je oefenslide op',text:'Klik op Slide opslaan. In deze tutorial krijg je alleen een bevestiging: je echte gegevens blijven intact.',example:'Normaal: opslaan → bevestiging → slide in het overzicht.',action:'save'}
        ]},
        {id:'company',icon:'image',title:'Velden van Vastgoed Experts',description:'Leer de bedrijfsvelden, status, prijs en het energielabel kennen.',minutes:2,steps:[
            {target:'#bedrijfSelect',title:'Vastgoed Experts',text:'Kies Vastgoed Experts om de bijbehorende velden te tonen.',example:'Bedrijf: Vastgoed Experts',editor:'pand',field:'Bedrijf',value:'Vastgoed Experts'},
            {target:'#energieLabelWrapper',title:'Vul het energielabel in',text:'Dit veld hoort bij Vastgoed Experts. Probeer bijvoorbeeld A of B.',example:'Energielabel: A',field:'EnergieLabel'},
            {target:'#fieldStatus',title:'De juiste status',text:'Kies de status die bij het pand hoort. Deze wordt in het bestaande slideontwerp verwerkt.',example:'Te koop · Verkocht · Te huur · Verhuurd · Onder optie'},
            {target:'#fieldPrijsSuffix',title:'Prijs en toevoeging',text:'Het bedrag en de toevoeging worden samen getoond. Gebruik p.m. bij huur per maand.',example:'450000 + k.k. → € 450.000 k.k.'},
            {target:'#editorActions',title:'Oefen met opslaan',text:'Klik op opslaan om deze oefening af te ronden.',example:'Ook bij bewerken blijven de bedrijfsspecifieke velden behouden.',action:'save'}
        ]},
        {id:'mortgage',icon:'chart',title:'Hypotheekrentes tonen',description:'Stel een hypotheekslide in zonder zelf percentages in te voeren.',minutes:2,steps:[
            {target:'#typeSelect',title:'Kies Hypotheek',text:'De Financiële Experts wordt automatisch gekozen. De renteafbeelding en het ontwerp worden door de speler ingevuld.',example:'Geen adres, prijs of eigen renteafbeelding nodig.',editor:'hypotheek'},
            {target:'#fieldDurationSeconds',title:'Geef bezoekers leestijd',text:'Vul bijvoorbeeld 18 seconden in. De duur van de slide staat los van de automatische renteverversing van 30 minuten.',example:'Weergaveduur: 18 sec\nRenteafbeelding vernieuwen: iedere 30 min',field:'DurationSeconds'},
            {target:'#editorActions',title:'Hypotheekslide opslaan',text:'Klik op opslaan. In de echte omgeving doet de slide mee zodra deze actief is en het beheer gesloten is.',example:'De leverancier bepaalt de actualiteit van de rentepercentages.',action:'save'}
        ]},
        {id:'upload',icon:'image',title:'Een afbeelding of PDF uploaden',description:'Voeg eigen content toe en controleer de preview vóór het opslaan.',minutes:3,steps:[
            {target:'#typeSelect',title:'Een vrije slide',text:'Deze soort slide is voor eigen content, zoals een flyer, nieuwsbrief of mededeling.',example:'Gebruik bij voorkeur een staand ontwerp van 9:16.',editor:'vrije-slide'},
            {target:'#vrijeSlideUploadWrapper',title:'Kies een oefenbestand',text:'Kies een JPG, JPEG, PNG, GIF of PDF op je computer. Je kunt ook onze voorbeeldafbeelding gebruiken. Er wordt niets geüpload tijdens de oefening.',example:'JPG / JPEG / PNG / GIF / PDF',action:'upload',sample:true},
            {target:'.form-preview-card',title:'Controleer je keuze',text:'Klik op de afbeelding om te vergroten. Sluit met Escape. De titel en interne notitie zijn alleen voor beheer. Bij een PDF zie je een herkenningskaart; het volledige document bekijk je later in het beheervoorbeeld en het kantoorscherm.',example:'Bij bewerken: laat de upload leeg om het huidige bestand te houden.'},
            {target:'#editorActions',title:'Bewaar je oefening',text:'Klik op Slide opslaan. We bevestigen de oefenhandeling zonder je bestand naar de server te sturen.',example:'In de echte omgeving staat de upload na opslaan bij de vrije slide.',action:'save'}
        ]},
        {id:'edit',icon:'edit',title:'Een slide bewerken',description:'Open een bestaande slide, pas deze aan en sla de wijziging op.',minutes:2,steps:[
            {target:'#slideRows .row-actions',title:'Open de oefenslide',text:'Klik op Bewerken bij de eerste oefenslide. Je komt in dezelfde editor als bij een echte slide.',example:'Oefenpand 12 → Bewerken',action:'edit',view:'slides'},
            {target:'#titelInput',title:'Pas de titel aan',text:'Verander het adres of de titel. Je kunt ook de andere velden aanpassen. Annuleren bewaart niets.',example:'Oefenpand 12 → Oefenpand 14',editor:'keep',field:'Titel'},
            {target:'#editorActions',title:'Sla de wijziging op',text:'Klik op de opslagknop. In de echte omgeving volgt een groene bevestiging en ververst de speler de slidelijst.',example:'Rode melding? Controleer het genoemde veld en sla opnieuw op.',action:'save'}
        ]},
        {id:'visibility',icon:'pause',title:'Zichtbaarheid en duur',description:'Verberg een slide tijdelijk en zet deze later weer aan.',minutes:2,steps:[
            {target:'#slideRows .row-actions',title:'Zet de oefenslide uit',text:'Klik op de pauzeknop. De slide krijgt de status Inactief en blijft bewaard.',example:'Groen Actief → grijs Inactief',action:'deactivate',view:'slides'},
            {target:'#slideRows .row-actions',title:'Zet de slide weer aan',text:'Klik op de afspeelknop om de oefenslide weer actief te maken.',example:'Grijs Inactief → groen Actief',action:'activate'},
            {target:'#fieldDurationSeconds',title:'Bepaal de duur',text:'In de editor kies je het aantal seconden. Een korte titel vraagt minder leestijd dan een lange mededeling.',example:'Minimaal 1 seconde. Bijvoorbeeld 10 of 18 seconden.',editor:'pand',field:'DurationSeconds'},
            {target:'#fieldIsActief',title:'Zichtbaarheid in de editor',text:'Ook hier kun je kiezen of een slide zichtbaar is. Kies Nee als je iets wilt klaarzetten voor later.',example:'Opslaan met Nee = bewaren zonder te tonen.'}
        ]},
        {id:'order',icon:'slides',title:'De afspeelvolgorde aanpassen',description:'Verplaats slides met de pijltjes en bekijk het resultaat.',minutes:2,steps:[
            {target:'#slideRows .order-controls',title:'Verplaats de eerste slide',text:'Klik op het pijltje omlaag bij de eerste oefenslide. De twee oefenslides wisselen van plek.',example:'1. Oefenpand 12 → 2. Oefenpand 12',action:'move',view:'slides'},
            {target:'#slideRows',title:'Bekijk de nieuwe volgorde',text:'De nummers zijn direct aangepast. Op het scherm worden alleen actieve slides in deze volgorde getoond.',example:'Tip: wis filters voordat je de complete afspeelvolgorde bepaalt.'}
        ]},
        {id:'delete',icon:'trash',title:'Een slide verwijderen',description:'Oefen veilig met de bevestiging en ken het alternatief.',minutes:2,steps:[
            {target:'#slideRows .row-actions',title:'Kies de prullenbak',text:'Klik op de prullenbak bij de eerste oefenslide. Verwijderen vraagt altijd eerst om bevestiging.',example:'Wil je een slide bewaren voor later? Gebruik dan deactiveren.',action:'delete-open',view:'slides'},
            {target:'#practiceDelete',title:'Bevestig de oefenhandeling',text:'Klik op Verwijderen. Alleen de oefenslide verdwijnt. Bij een echte slide is deze actie definitief.',example:'Annuleren sluit de bevestiging zonder iets te verwijderen.',action:'delete'},
            {target:'#slideRows',title:'Controleer het overzicht',text:'De oefenslide is uit de lijst. Je echte slides zijn onaangeraakt en komen terug zodra je deze tutorial verlaat.',example:'Je kunt altijd opnieuw beginnen om de oefening te herhalen.'}
        ]},
        {id:'updates',icon:'update',title:'Software-updates oefenen',description:'Controleer een versie en ontdek hoe planning, back-ups en herstel werken.',minutes:4,steps:[
            {target:'#updateVersions',title:'Welke versie gebruik je?',text:'Geïnstalleerd is de versie op deze computer. De app zoekt bij de start en elke zes uur naar goedgekeurde updates. Hier oefen je met verzonnen versies.',example:'1.2.90 staat op de computer. Een streepje betekent dat er nog geen nieuwe versie wordt getoond.'},
            {target:'#practiceCheck',title:'Controleer zelf',text:'Klik op Nu controleren. In deze oefening verandert alleen het voorbeeld. Er gaat geen verzoek naar de updateserver.',example:'In de echte app kun je na een minuut opnieuw controleren.',action:'check-update'},
            {target:'#updateTransfer',title:'Werk rustig verder',text:'Een nieuwe versie wordt op de achtergrond gedownload. Lees onder Release-informatie wat er verandert. Bij 100% wordt het bestand gecontroleerd.',example:'65% gedownload · versie 1.2.91'},
            {target:'#updateWindow',title:'Laat de app aan',text:'Sluit alle beheervensters en voorbeelden. Laat de app in het systeemvak draaien. De installatie wacht minimaal een minuut zonder beheer en start alleen in het nachtvenster.',example:'Om 03.00 uur met een open beheerpagina blijft de update wachten.'},
            {target:'#updateBackup',title:'Je gegevens blijven bewaard',text:'De app controleert eerst een kopie van je slides en uploads. Lukt dat niet, dan stopt de installatie. Laat de back-upmap intact.',example:'Na een geslaagde installatie start de app opnieuw en gaat de slideshow verder.'},
            {target:'#updateHistory',title:'Controleer het resultaat',text:'Lees de nieuwste melding en vergelijk het versienummer. In dit voorbeeld is een bestand afgekeurd. De oude versie blijft draaien.',example:'Bij een tijdelijke netwerkfout probeert de app het na een uur opnieuw.'},
            {target:'#practiceChoice',title:'Reageer op een fout',text:'De controle keurt een bestand af. Kies hieronder wat je doet. Beide keuzes zijn alleen een oefening.',example:'Noteer de versie en de fout. Laat herstel van de gecontroleerde back-up over aan je beheerder.',action:'report-update'},
            {target:'#updateHistory',title:'Controleer na herstel',text:'In dit voorbeeld heeft de beheerder het probleem opgelost. Lees de bevestiging, controleer de versie en bekijk je slides in het beheervoorbeeld.',example:'Versie 1.2.91 geïnstalleerd en opnieuw gestart.'},
            {target:'#updateTransfer',title:'Wat betekent goedkeuring verlopen?',text:'Stel dat deze computer maanden uit stond. De informatie is echt, maar de toestemming voor installatie is verlopen. Je kunt doorwerken. De app controleert over zes uur opnieuw.',example:'Ook bij 100% download blijft installatie geblokkeerd. Vraag je beheerder om hulp als je een update verwacht.'}
        ]},
        {id:'live',icon:'screen',title:'De liveweergave controleren',description:'Begrijp het staande scherm, de welkomstmelding en het verversen.',minutes:2,steps:[
            {target:'[data-nav="live"]',title:'Hier open je het scherm',text:'Het openbare kantoorscherm toont tijdens beheer de welkomstmelding. Kies Beheervoorbeeld om de actieve slides lokaal te controleren. Tijdens deze oefening blijven we veilig in het helpcentrum.',example:'De liveweergave gebruikt dezelfde actieve slides als de speler.',view:'slides'},
            {target:'#practiceLive',title:'Actieve slides tijdens onderhoud',text:'Dit is de echte speler in het originele 9:16-formaat. Hier zie je opgeslagen actieve slides. Het openbare kantoorscherm blijft de welkomstmelding tonen.',example:'Voor normale weergave: sluit alle beheertabbladen. De speler hervat vanzelf.',live:true},
            {target:'#practiceLive',title:'Wijzigingen verschijnen vanzelf',text:'De slidelijst wordt elke 3 seconden gecontroleerd. De renteafbeelding wordt onafhankelijk daarvan iedere 30 minuten vernieuwd.',example:'Een ontbrekende afbeelding? Controleer de link, het bestand en de internetverbinding.',live:true}
        ]}
    ];
    function save() { try { localStorage.setItem(key, JSON.stringify(progress)); } catch { /* Tutorials also work without storage. */ } }
    function fields() {
        return Object.fromEntries([...form.elements].filter(el=>el.name && el.type !== 'file' && el.type !== 'hidden').map(el=>[el.name,el.value]));
    }
    function putFields(values) {
        Object.entries(values || {}).forEach(([name,value])=>{const el=form.elements.namedItem(name);if(el && el.type !== 'file' && el.type !== 'hidden')el.value=value;});
        toggleTypeFields(); updateAfbeeldingPreview();
    }
    function remember(status='paused') {
        if (!active) return;
        progress[active.id] = {step:stepIndex,done:[...practiced],skipped:[...skipped],status,values:fields(),demo};
        save();
    }
    function renderCards() {
        $('tutorialCards').replaceChildren();
        let completed=0;
        tutorials.forEach(tutorial=>{
            const state=progress[tutorial.id] || {};
            const done=Array.isArray(state.done)?state.done.length:0;
            const total=tutorial.steps.length;
            if(state.status==='completed')completed++;
            const card=document.createElement('article');card.className='tutorial-card';card.dataset.search=`${tutorial.title} ${tutorial.description}`.toLocaleLowerCase('nl');
            card.innerHTML=`<div class="tutorial-top"><span class="stat-icon"><svg class="icon"><use href="#icon-${tutorial.icon}" /></svg></span><span class="tutorial-meta">${tutorial.minutes} min · ${total} stappen</span></div><h3>${tutorial.title}</h3><p>${tutorial.description}</p><progress max="${total}" value="${done}" aria-label="Voortgang ${tutorial.title}"></progress><span class="tutorial-meta">${done} van ${total} stappen afgerond${state.status==='completed'?' · Voltooid':state.status==='paused'?' · Gepauzeerd':state.status==='reviewed'?' · Stappen overgeslagen':''}</span><div class="tutorial-actions"><button type="button" class="btn btn-primary btn-sm" data-start-tour="${tutorial.id}">${state.status==='paused'?'Hervatten':state.status==='completed'?'Nog eens oefenen':'Start tutorial'}</button><button type="button" class="btn btn-outline-secondary btn-sm" data-restart-tour="${tutorial.id}" aria-label="${tutorial.title} opnieuw starten">↺ Opnieuw</button></div>`;
            $('tutorialCards').append(card);
        });
        $('tutorialCompletion').textContent=`${completed} van ${tutorials.length} voltooid`;
        filterHelp();
    }
    function filterHelp() {
        const term=$('helpSearch').value.toLocaleLowerCase('nl').trim();let count=0;
        document.querySelectorAll('.tutorial-card, #faqList details').forEach(el=>{el.hidden=!(el.dataset.search || el.textContent.toLocaleLowerCase('nl')).includes(term);if(!el.hidden)count++;});
        $('helpNoResults').hidden=count>0;
    }
    function demoRows() {
        $('slideRows').replaceChildren();
        demo.forEach((slide,index)=>{
            const row=document.createElement('tr');Object.assign(row.dataset,{id:slide.id,company:'Reliplan',type:'pand',active:String(slide.active),search:slide.title+' Reliplan Oefening'});
            row.innerHTML=`<td><div class="order-controls"><span class="order-number">${index+1}</span><div><button type="button" class="icon-button" data-demo="up" ${index===0?'disabled':''} aria-label="Oefenslide omhoog"><svg class="icon"><use href="#icon-up" /></svg></button><button type="button" class="icon-button" data-demo="down" ${index===demo.length-1?'disabled':''} aria-label="Oefenslide omlaag"><svg class="icon"><use href="#icon-down" /></svg></button></div></div></td><td><div class="slide-identity"><div class="slide-thumbnail"><svg class="icon"><use href="#icon-image" /></svg></div><div><span class="slide-title"></span><div class="meta-text">Oefenslide · Rotterdam</div></div></div></td><td>Reliplan<div class="meta-text">Te koop</div></td><td><span class="status-badge ${slide.active?'is-active':'is-inactive'}"><i></i>${slide.active?'Actief':'Inactief'}</span></td><td>10 sec</td><td><div class="row-actions"><button type="button" class="btn btn-outline-secondary btn-sm" data-demo="edit">Bewerken</button><button type="button" class="icon-button" data-demo="toggle" aria-label="${slide.active?'Deactiveren':'Activeren'}"><svg class="icon"><use href="#icon-${slide.active?'pause':'play'}" /></svg></button><button type="button" class="icon-button danger" data-demo="delete-open" aria-label="Oefenslide verwijderen"><svg class="icon"><use href="#icon-trash" /></svg></button></div></td>`;
            row.querySelector('.slide-title').textContent=slide.title;
            $('slideRows').append(row);
        });
        dashboard.applyFilters();
    }
    function prepareEditor(type) {
        dashboard.openEditor(false);
        if(type && type!=='keep') {form.elements.Type.value=type;toggleTypeFields();updateAfbeeldingPreview();}
    }
    function begin(id,restart=false) {
        const tutorial=tutorials.find(t=>t.id===id);if(!tutorial)return;
        if(active)finish(false);
        focusBefore=document.activeElement;
        const originalRows=document.createDocumentFragment();while($('slideRows').firstChild)originalRows.append($('slideRows').firstChild);
        snapshot={rows:originalRows,values:fields(),files:form.elements.VrijeSlideUpload.files,view:dashboard.view,editorHidden:$('editorPanel').hidden,editorTitle:$('editorTitle').textContent,search:$('slideSearch').value,company:$('companyFilter').value,status:document.querySelector('[data-status].active').dataset.status};
        active=tutorial;
        document.body.classList.add('tutorial-running');
        const state=!restart && progress[id]?.status==='paused'?progress[id]:{};
        stepIndex=Math.min(Math.max(0,Number(state.step)||0),tutorial.steps.length-1);
        practiced=new Set(Array.isArray(state.done)?state.done:[]);skipped=new Set(Array.isArray(state.skipped)?state.skipped:[]);
        demo=Array.isArray(state.demo)&&state.demo.length?state.demo:[{id:'practice-1',title:'Oefenpand 12',active:true},{id:'practice-2',title:'Oefenpand 24',active:true}];
        putFields({Type:'pand',Bedrijf:'Reliplan',Status:'Te koop',Titel:'',Plaats:'Rotterdam',Prijs:'450000',PrijsSuffix:'k.k.',EnergieLabel:'',Afbeelding:'',Extra:'',DurationSeconds:'10',IsActief:'true',...state.values});
        form.elements.VrijeSlideUpload.value='';
        $('editorTitle').textContent='Oefenslide · er wordt niets opgeslagen';
        $('practiceBanner').hidden=false;$('welcomeHint').hidden=true;
        dashboard.resetFilters();demoRows();
        showStep();
    }
    function updateExercise(found = stepIndex >= 2) {
        dashboard.showView('help');
        $('helpCenter').hidden=true;
        $('practiceUpdates').hidden=false;
        $('practiceCheck').disabled=stepIndex!==1 || found;
        const expired=stepIndex===8;
        $('approvalExpired').hidden=!expired;
        $('signedVersion').textContent=found?'1.2.91':'—';
        $('approvalUntil').textContent=expired?'Gisteren, 02.15':found?'Over 30 dagen':'—';
        $('installed').textContent=stepIndex>=7?'1.2.91':'1.2.90';
        $('available').textContent=found && stepIndex<7?'1.2.91':'—';
        $('checked').textContent=found?'Vandaag, 02.15':'—';
        $('releaseNotes').textContent=found?'Verbeterde weergave van foto’s.':'Nog geen informatie.';
        $('download').hidden=!found || stepIndex>=7;
        $('download').value=stepIndex>=3?100:65;
        $('percent').textContent=$('download').hidden?'':$('download').value+'% gedownload';
        const message=expired?'Niet bevestigd of er een nieuwere versie is. De app blijft controleren.':stepIndex===7?'Versie 1.2.91 geïnstalleerd en opnieuw gestart.':stepIndex>=5?'Bestand afgekeurd. Installatie gestopt.':stepIndex>=3?'Wacht op installatie.':found?'Download gestart.':'Controle gepland.';
        $('updateMessage').textContent=message;
        const row=document.createElement('li');
        row.className='list-group-item';row.textContent=message;
        $('updateHistory').replaceChildren(row);
        $('practiceChoice').hidden=stepIndex!==6;
        $('practiceAdvice').textContent='';
        $('practiceUpdates').querySelectorAll('details').forEach(el=>el.open=false);
    }
    $('practiceCheck').onclick=()=>{
        if(current()?.action!=='check-update')return;
        lastAction='check-update';updateExercise(true);refreshReady();
    };
    $('practiceIgnore').onclick=()=>{
        lastAction='';$('practiceAdvice').textContent='Dat is onveilig. Laat het afgekeurde bestand staan en vraag hulp.';refreshReady();
    };
    $('practiceReport').onclick=()=>{
        lastAction='report-update';$('practiceAdvice').textContent='Goed gekozen. Je back-up blijft intact. Er is geen bericht verstuurd.';refreshReady();
    };
    function current() {return active?.steps[stepIndex];}
    function showStep() {
        lastAction='';
        const step=current();if(!step)return;
        $('practiceDelete')?.remove();$('practiceSample')?.remove();
        const existingLive=$('practiceLive');if(existingLive)existingLive.hidden=!step.live;
        if(step.view){dashboard.showView(step.view);$('editorPanel').hidden=true;}
        if(step.editor)prepareEditor(step.editor);
        // Make back/skip navigation deterministic even when an exercise was not performed.
        if(active.id==='create' && stepIndex>=2){form.elements.Bedrijf.value='Reliplan';toggleTypeFields();}
        if(active.id==='company' && stepIndex>=1){form.elements.Bedrijf.value='Vastgoed Experts';toggleTypeFields();}
        if(active.id==='delete' && stepIndex===1)createDeletePrompt(demo[0]?.id);
        if(active.id==='updates')updateExercise();
        if(step.live)createLivePreview();
        if(step.sample){const button=document.createElement('button');button.id='practiceSample';button.type='button';button.className='btn btn-outline-secondary btn-sm mt-2';button.textContent='Voorbeeldafbeelding gebruiken';button.addEventListener('click',sampleUpload);$('vrijeSlideUploadWrapper').append(button);}
        $('tourSpotlight').hidden=false;$('tourCard').hidden=false;
        $('tourCounter').textContent=`${active.title} · ${stepIndex+1}/${active.steps.length}`;
        $('tourTitle').textContent=step.title;$('tourText').textContent=step.text;
        $('tourExample').replaceChildren();
        const exampleText = document.createElement('span');
        exampleText.textContent = step.example;
        const exampleVisual = document.createElement('div');
        exampleVisual.className = 'example-visual';
        if (active.id === 'visibility') {
            exampleVisual.innerHTML = '<span class="status-badge is-active"><i></i>Actief</span><span aria-hidden="true">↔</span><span class="status-badge is-inactive"><i></i>Inactief</span>';
        } else if (active.id === 'order') {
            exampleVisual.innerHTML = '<span class="example-tile">1 · Pand</span><span aria-hidden="true">↓ ↑</span><span class="example-tile">2 · Hypotheek</span>';
        } else if (step.action === 'save') {
            exampleVisual.innerHTML = '<svg class="icon"><use href="#icon-check" /></svg><strong>De slide is opgeslagen</strong>';
        } else {
            exampleVisual.innerHTML = `<svg class="icon"><use href="#icon-${active.icon}" /></svg><strong>Zo werkt het</strong>`;
        }
        $('tourExample').append(exampleVisual, exampleText);
        $('tourProgress').max=active.steps.length;$('tourProgress').value=practiced.size;
        $('tourPrevious').disabled=stepIndex===0;
        $('tourNext').textContent=stepIndex===active.steps.length-1?'Afronden':'Volgende';
        $('tourFeedback').textContent='';
        refreshReady();
        const target=document.querySelector(step.target);
        const bounds = target?.getBoundingClientRect();
        const cardWidth = $('tourCard').offsetWidth;
        docked = !!bounds && bounds.left < cardWidth + 30 && innerWidth - bounds.right < cardWidth + 30;
        target?.scrollIntoView({block: docked ? 'start' : 'center', inline:'center', behavior:'instant'});
        if (docked && target) window.scrollBy({top:target.getBoundingClientRect().top - 20, behavior:'instant'});
        $('tourTitle').focus({preventScroll:true});
        position();remember();
    }
    function createLivePreview() {
        $('editorPanel').hidden=true;$('slidesPanel').hidden=true;
        let panel=$('practiceLive');
        if(!panel){panel=document.createElement('section');panel.id='practiceLive';panel.className='panel';panel.innerHTML='<div class="panel-heading"><h2>Lokaal beheervoorbeeld</h2><span class="status-badge is-active">9:16</span></div><div class="live-stage"><div style="position:relative;width:216px;height:384px;overflow:hidden"><iframe title="Echte speler tijdens oefening" src="/Beheervoorbeeld/speler" style="width:1080px;height:1920px;border:0;transform:scale(.2);transform-origin:top left"></iframe></div></div>'; $('practiceBanner').after(panel);}
        panel.hidden=false;
    }
    function sampleUpload() {
        const svg='<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960"><rect width="540" height="960" fill="#142B49"/><text x="270" y="440" text-anchor="middle" fill="white" font-family="sans-serif" font-size="36">Welkom!</text><text x="270" y="500" text-anchor="middle" fill="#93B4FA" font-family="sans-serif" font-size="20">Dit is een oefenafbeelding</text></svg>';
        const img=new Image();const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        img.onload=()=>{const canvas=document.createElement('canvas');canvas.width=540;canvas.height=960;canvas.getContext('2d').drawImage(img,0,0);URL.revokeObjectURL(url);canvas.toBlob(blob=>{if(!active||!blob)return;const data=new DataTransfer();data.items.add(new File([blob],'oefenafbeelding.png',{type:'image/png'}));form.elements.VrijeSlideUpload.files=data.files;form.elements.VrijeSlideUpload.dispatchEvent(new Event('change',{bubbles:true}));},'image/png');};img.src=url;
    }
    function createDeletePrompt(id) {
        $('practiceDelete')?.remove();const prompt=document.createElement('section');prompt.id='practiceDelete';prompt.className='panel mb-3';prompt.innerHTML='<div class="panel-body"><h2>Oefenslide verwijderen?</h2><p>Dit is alleen een oefening. Je echte slides blijven bewaard.</p><div class="d-flex gap-2"><button class="btn btn-outline-secondary" type="button" data-cancel-demo>Annuleren</button><button class="btn btn-danger" type="button" data-confirm-demo>Verwijderen</button></div></div>';
        $('slidesPanel').before(prompt);
        prompt.querySelector('[data-cancel-demo]').onclick=()=>{prompt.remove();if(active?.id==='delete'&&stepIndex===1){stepIndex=0;showStep();}};
        prompt.querySelector('[data-confirm-demo]').onclick=()=>{demo=demo.filter(s=>s.id!==id);demoRows();prompt.querySelector('p').textContent='De oefenslide is verwijderd. Je echte gegevens zijn niet gewijzigd.';prompt.querySelector('[data-confirm-demo]').disabled=true;lastAction='delete';refreshReady();};
    }
    function ready() {
        const step=current();if(!step)return false;
        if(step.action)return lastAction===step.action;
        if(step.field){const value=form.elements.namedItem(step.field)?.value.trim();return step.value?value===step.value:step.field==='DurationSeconds'?Number(value)>=1:!!value;}
        return true;
    }
    function refreshReady() {
        if(!active)return;
        const complete=ready();$('tourNext').disabled=!complete;
        $('tourFeedback').textContent=complete&&(current().action||current().field)?'Goed gedaan. Je kunt verder.':!complete?'Probeer de handeling in het gemarkeerde onderdeel, of sla deze stap over.':'';
        position();
    }
    function position() {
        if(!active || positioning)return;positioning=true;
        requestAnimationFrame(()=>{
            positioning=false;if(!active)return;
            const target=document.querySelector(current().target);
            if(!target)return;
            const r=target.getBoundingClientRect(), spot=$('tourSpotlight'), card=$('tourCard'), margin=12;
            Object.assign(spot.style,{top:(r.top-5)+'px',left:(r.left-5)+'px',width:(r.width+10)+'px',height:(r.height+10)+'px'});
            const w=card.offsetWidth,h=card.offsetHeight;
            let left=r.right+18,top=r.top;
            if(left+w>innerWidth-margin){left=r.left-w-18;if(left<margin){left=Math.max(margin,Math.min(r.left,innerWidth-w-margin));top=r.bottom+16;if(top+h>innerHeight-margin)top=r.top-h-16;}}
            if (docked) { left=(innerWidth-w)/2; top=innerHeight-h-margin; }
            left=Math.max(margin,Math.min(left,innerWidth-w-margin));top=Math.max(margin,Math.min(top,innerHeight-h-margin));
            card.style.left=left+'px';card.style.top=top+'px';
        });
    }
    function finish(completed=false) {
        if(!active)return;
        remember(completed?(skipped.size?'reviewed':'completed'):'paused');
        $('practiceUpdates').hidden=true;
        active=null;
        document.body.classList.remove('tutorial-running');
        $('tourCard').hidden=true;$('tourSpotlight').hidden=true;$('practiceBanner').hidden=true;
        $('practiceDelete')?.remove();$('practiceSample')?.remove();$('practiceLive')?.remove();
        $('slideRows').replaceChildren(snapshot.rows);
        putFields(snapshot.values);form.elements.VrijeSlideUpload.files=snapshot.files;updateAfbeeldingPreview();
        $('editorTitle').textContent=snapshot.editorTitle;
        dashboard.resetFilters();$('slideSearch').value=snapshot.search;$('companyFilter').value=snapshot.company;
        document.querySelector(`[data-status="${snapshot.status}"]`).click();
        dashboard.showView('help');$('editorPanel').hidden=true;
        renderCards();$('pageTitle').scrollIntoView({block:'start'});
        const resume=document.querySelector(`[data-start-tour="${progressId}"]`);
        (resume || focusBefore)?.focus({preventScroll:true});
    }
    let progressId='intro';
    window.SignageHelp={get active(){return !!active;},start:(id,restart=false)=>{progressId=id;begin(id,restart);}};
    document.addEventListener('click',event=>{
        const start=event.target.closest('[data-start-tour], [data-restart-tour]');
        if(start){event.preventDefault();progressId=start.dataset.startTour||start.dataset.restartTour;begin(progressId,!!start.dataset.restartTour);return;}
        if(!active)return;
        const link=event.target.closest('a');
        if(link){event.preventDefault();if(link.id==='cancelEditor'){finish(false);}else{$('tourFeedback').textContent='Pauzeer eerst de tutorial om naar een andere pagina te gaan.';}return;}
        const button=event.target.closest('[data-demo]');if(!button)return;
        const id=button.closest('tr').dataset.id,index=demo.findIndex(s=>s.id===id),slide=demo[index];if(!slide)return;
        const action=button.dataset.demo;
        if(action==='edit'){putFields({...fields(),Titel:slide.title});prepareEditor('pand');lastAction='edit';}
        if(action==='toggle'){slide.active=!slide.active;lastAction=slide.active?'activate':'deactivate';demoRows();}
        if(action==='up'||action==='down'){const next=index+(action==='up'?-1:1);if(next>=0&&next<demo.length){[demo[index],demo[next]]=[demo[next],demo[index]];demoRows();lastAction='move';}}
        if(action==='delete-open'){createDeletePrompt(id);lastAction='delete-open';}
        refreshReady();remember();
    },true);
    // Capture every submit while practicing, including requestSubmit from the delete dialog.
    document.addEventListener('submit',event=>{
        if(!active)return;event.preventDefault();event.stopImmediatePropagation();
        if(event.target===form){lastAction='save';refreshReady();remember();}
    },true);
    document.addEventListener('input',event=>{if(!active)return;if(event.target.id==='slideSearch')lastAction='search';refreshReady();remember();});
    document.addEventListener('change',event=>{if(!active)return;if(event.target.id==='vrijeSlideUploadInput'){const file=event.target.files[0];lastAction=file&&/\.(jpe?g|png|gif|pdf)$/i.test(file.name)?'upload':'';}refreshReady();remember();});
    $('statusTabs').addEventListener('click',()=>{if(active){lastAction='tab';refreshReady();}});
    $('tourNext').onclick=()=>{if(!active||!ready())return;practiced.add(stepIndex);skipped.delete(stepIndex);if(stepIndex===active.steps.length-1)finish(true);else{stepIndex++;showStep();}};
    $('tourPrevious').onclick=()=>{if(stepIndex>0){stepIndex--;showStep();}};
    $('tourSkip').onclick=()=>{skipped.add(stepIndex);practiced.delete(stepIndex);if(stepIndex===active.steps.length-1)finish(true);else{stepIndex++;showStep();}};
    $('tourPause').onclick=()=>finish(false);$('tourStop').onclick=()=>finish(false);
    $('tourRestart').onclick=()=>{if(active){const id=active.id;begin(id,true);}};
    document.addEventListener('keydown', event => {
        if (!active || $('imageZoom').open) return;
        if (event.key === 'Escape') { event.preventDefault(); finish(false); return; }
        if (event.key !== 'Tab') return;
        const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';
        const target = document.querySelector(current().target);
        const controls = [...(target?.matches(selector) ? [target] : []), ...(target?.querySelectorAll(selector) || []), ...$('tourCard').querySelectorAll(selector)]
            .filter(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
        if (!controls.length) return;
        event.preventDefault();
        const index = controls.indexOf(document.activeElement);
        const next = index < 0 ? (event.shiftKey ? controls.length - 1 : 0) : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
        controls[next].focus({preventScroll:true});
    });
    window.addEventListener('scroll',position,true);window.addEventListener('resize',position);
    window.addEventListener('pagehide',()=>{if(active)remember();});
    $('helpSearch').addEventListener('input',filterHelp);
    let seen=false;try{seen=localStorage.getItem('signage.help.welcome')==='seen';}catch{}
    $('welcomeHint').hidden=seen||dashboard.view==='help'||!$('editorPanel').hidden;
    $('dismissWelcome').onclick=()=>{$('welcomeHint').hidden=true;try{localStorage.setItem('signage.help.welcome','seen');}catch{}};
    document.querySelector('#welcomeHint [data-start-tour]').addEventListener('click',()=>{try{localStorage.setItem('signage.help.welcome','seen');}catch{}});
    renderCards();
    if(dashboard.view==='help' && new URLSearchParams(location.search).get('tutorial')==='updates'){
        history.replaceState(null,'','/?view=help');
        window.SignageHelp.start('updates');
    }
})();
