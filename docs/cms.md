# Hjemmesideværksted

Åbn `/cms` på den selvstændige Cloudflare-portal. Anton og Peter bruger deres eksisterende Microsoft 365-administratorkonti. Havekontoret viser også linket **Redigér hjemmeside** for administratorer. Kunder og driftsroller har ikke CMS-adgang.

## Arbejdsgang

1. Vælg forsiden eller en af de seks eksisterende landingssider.
2. Redigér tekster, links, billeder, video-URL, billedbeskrivelser eller SEO-titel og beskrivelse.
3. **Gem kladde** gemmer fælles serverdata uden at ændre den offentlige side.
4. **Gennemgå preview** viser den gemte kladde med computer-, tablet- eller mobilbredde. Interaktive funktioner er deaktiveret i preview; video vises med plakatbillede.
5. **Publicér…** og en særskilt godkendelse udgiver hele den aktuelle kladde. Ingen ændringer udgives alene ved at skrive eller gemme.
6. **Historik** viser gemte kladder og publiceringer med tidspunkt og forfatter. Gendan laver en ny kladde, som kræver preview og ny publicering. Op til 30 snapshots bevares; store historikker begrænses yderligere til ca. 1,8 MB.

Begge administratorer deler samme kladde og mediebibliotek. Optimistisk versionskontrol afviser samtidige, forældede writes. Ved en konflikt bliver rettelserne i editoren, så de kan kopieres inden genindlæsning. Ikke gemte rettelser opbevares kun i den åbne fane; lukning eller browsernedbrud kan miste dem.

## Billeder og AI

JPG, PNG, WebP og GIF accepteres. Fotos optimeres i browseren til højst 1.920 pixels og WebP, før de uploades. Maks. 5 MB pr. upload, 100 biblioteksbilleder. SVG og kodefiler afvises. Kladdemedier kræver administratorlogin. En billedfil bliver offentligt tilgængelig, når dens URL indgår i publiceret indhold. Ingen offentlig R2-bucket eller filoversigt.

Video ændres med en HTTPS-video-URL hos eksisterende videohost; CMS'et uploader ikke videofiler. Billedudskiftninger opdaterer også galleri-popup, og kontaktformularens mailadresse følger sidens mailto-link.

ChatGPT-værkstedet laver en skrivebrief for et valgt tekstfelt. Administratoren kopierer den til sin egen ChatGPT og indsætter svaret til gennemgang i kladden. Ingen automatisk overførsel eller direkte OpenAI API-integration. AI-forslag udgives aldrig automatisk.

## Drift

CMS-data ligger separat fra havekontoret i den eksisterende D1-tabel `portal_state`, id `website-cms`. Medier ligger i den private R2-binding under `website-media/`. Ingen nye bindings, miljøhemmeligheder eller SQL-migrationer kræves. Offentlige sider serverrenderes med publicerede overrides, SEO-metadata og relevante tekstværdier i JSON-LD. Originalindholdet er fortsat kilden i Git, og en tom publiceret override genskaber originalen.

Hvis hjemmesidens indholdsskabelon ændres i kildekoden, ændres CMS-baseline. Eksisterende ikke tomme kladder må da gennemgås/migreres af udvikleren før ny udgivelse; publicering blokeres ved mismatch. CMS'et tilføjer ikke vilkårlige HTML-sider eller scripts. Bevar feltidentitet og tilpas overrides, før en ændret skabelon sættes i drift.

`node scripts/test-all.mjs` omfatter `test-cms.mjs`: administratoradgang, kundeadskillelse, CSRF/origin, kladde/live, preview, review-token, versionkonflikter, historik, sikre indholdsfelter og adgang til kladde- og publicerede medier.
