# Checklist Tracciabilità

Programma per Windows 10 e 11 per controllare la tracciabilità: a sinistra i punti da controllare con i loro dati, a destra i calcoli che dicono subito se i conti tornano. In alto i dati generali, che valgono per tutta la tracciabilità. Creato da Stefano Motta.

## Scaricarlo

Scarica `ChecklistTracciabilita.exe` dall'[ultima release](https://github.com/motthz/checklist-tracciabilita/releases/latest) e aprilo. È un file solo, non si installa e funziona anche senza Internet.

La prima volta Windows può mostrare "PC protetto da Windows", perché il programma non ha ancora una firma digitale. Se l'hai scaricato da questa pagina, premi "Ulteriori informazioni" e poi "Esegui comunque".

## Aggiornamenti

All'avvio, e poi ogni sei ore, il programma chiede a GitHub se c'è una nuova release. Se c'è, la scarica, ne controlla l'impronta SHA-256 e la usa dalla volta dopo che lo apri. Si spegne da Impostazioni. A GitHub non viene mandato nessun dato delle checklist.

## Dove sono i dati

In `%APPDATA%\ChecklistTracciabilita`. Se accanto al programma c'è una cartella `dati`, salva lì (utile su chiavetta). Quello che elimini finisce nella sottocartella `cestino`. Gli aggiornamenti non toccano i dati.

## Fare una nuova versione

1. Carica le modifiche sul ramo `main`.
2. Apri [Nuova release](https://github.com/motthz/checklist-tracciabilita/releases/new), crea un tag con un numero più alto, tipo `v2.0.0`, e premi "Publish release".
3. In qualche minuto GitHub fa le prove, crea l'exe e lo aggiunge alla release. Da lì i programmi già in uso si aggiornano da soli.

Se una prova fallisce, l'exe non viene aggiunto e nessuno riceve l'aggiornamento: il motivo è nella scheda "Actions".

## Sorgenti

- `web/`: interfaccia (`app.js`), formule ed esiti (`engine.js`)
- `main.go`: salvataggio dei dati. `update.go`: aggiornamenti. `window_windows.go`: finestra
- `third_party/go-webview2`: libreria per la finestra, con una modifica descritta in `MODIFICHE.md`
- Creare l'exe a mano: `sh build.sh 1.8.0` (serve Go)
- Prove: `go test .` e `node --test test/engine.test.js`
