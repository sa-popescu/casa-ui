import fs from 'node:fs';

const WORDS = [
  'della','delle','degli','dello','dei','del','nella','nelle','nello','nel','questo','questa','questi','queste',
  'sono','essere','viene','vengono','puoi','devi','hai','con','per','dal','dalla','sul','sulla','anche','ancora',
  'oppure','quando','dove','come','senza','verso','dopo','prima','sempre','solo','soltanto','tutto','tutti','tutte',
  'nessun','nessuna','nessuno','alcun','una','uno','gli','che','non','piu','fino','alla','allo','alle','agli',
  'dispositivo','dispositivi','larghezza','altezza','colonne','righe','colonna','riga','scheda','pannello',
  'impostazioni','selezionata','selezionato','disponibile','disponibili','attiva','attivo','attive','attivi',
  'codice','codici','serratura','allarme','entita','entità','griglia','manuale','automatico','automatica',
  'valore','stato','mostra','nascondi','scegli','aggiungi','rimuovi','elimina','salva','chiudi','apri','conferma',
  'annulla','correlati','correlate','anteprima','meteo','previsioni','saluto','verticale','orizzontale','ricorda',
  'prova','richiede','invia','invio','rilasci','rilascio','riesce','resteranno','accessibili','chiusura','pagina',
  'impronta','passkey','metodo','rapido','cancella','richiesto','leggere','batteria','connessione','attributi',
  'lasci','vuoto','contestuale','dimostrative','esclusivamente','digita','verifica','applica','stesso','tipo',
  'calcolata','interne','derivata','impostata','sotto','formato','compatto','esteso','fissa','fisso','scelta',
  'numerico','pulsante','interruttore','indicatore','principale','secondaria','dinamico','circolare','incremento',
  'decremento','grafico','temperatura','icona','animata','seconda','info','spazio','base','automaticamente','passa',
  'velocita','pioggia','vento','umidita','pressione','visibilita','nuvolosita','condizione','punto','rugiada',
  'minima','massima','distanza','percentuale','copertura','nuvolosa','atmosferica','precipitazione','probabilita',
  'sintetica','descrizione','inserito','attivato','avviato','aggiornato','sbloccato','bloccato','aperto','reso',
  'disinserito','movimento','dimensione','limite','scorri','aprire','serve','giornaliero','orario','servizio',
  'decimale','decimali','ore','giorni','sezione','titolo','nome','utente','usato','saluti','manca','espansione',
  'luce','controllo','funzione','segnale','destinazione','associare','premuto','rilevata','rilevato','suono',
  'veicolo','notturno','campanello','persona','acquisizione','spenta','acceso','pronto','attivata','disattivata',
  'privacy','sensibilita','rilevamento','visione','notturna','istantanea','sirena','memoria','utilizzata',
  'aspirapolvere','pulizia','corso','pausa','ritorno','errore','spazzola','laterale','mappa','pulita','tempo',
  'filtro','livello','acqua','intensita','lavaggio','disturbare','tappeti','volume','voce','azzera','vita',
  'riconnessione','riuscita','cronologia','climatizzatore','tentativo','autorizzato','autorizzazione','completata',
  'completato','videocamera','accettato','confermato','selezione','configurata','permessi','necessari','eliminare',
  'configurazione','condivisa','installazione','supporta','salvataggio','modifiche','restano','aperte','perse',
  'opzioni','visibili','sufficiente','crea','vista','spostare','presenti','scrivi','filtrare','seleziona','lista',
  'ordinata','qui','integrazione','consigliamo','ricchi','documentazione','ufficiale','modalita','completi',
  'preferiti','biometria','locale','rapido','raggiunto','opzionale','suggerimento','scenari','sblocco',
];
const RE = new RegExp('[\\u00e0\\u00e8\\u00e9\\u00ec\\u00f2\\u00f9\\u00c0\\u00c8\\u00c9\\u00cc\\u00d2\\u00d9]|\\b(?:' + WORDS.join('|') + ')\\b', 'iu');

const isCode = (v) =>
  /^[\w.\-/@:#]+$/.test(v) ||
  /^[\d\s.,:%-]+$/.test(v) ||
  /(?:^|\s)(?:flex|grid|hidden|absolute|relative|rounded|border|text-\[|bg-\[|px-|py-|mt-|mb-|gap-|w-|h-)/.test(v);

for (const f of process.argv.slice(2)) {
  console.log('===== ' + f);
  fs.readFileSync(f, 'utf8')
    .split(/\r?\n/)
    .forEach((line, i) => {
      const out = [];
      const lits = line.match(/'[^'\n]{3,240}'|"[^"\n]{3,240}"|`[^`\n]{3,240}`/g) || [];
      for (const l of lits) {
        const b = l.slice(1, -1);
        if (isCode(b)) continue;
        if (!RE.test(b)) continue;
        if (line.includes('bt(' + l) || line.includes('t(' + l)) continue;
        out.push(b);
      }
      if (out.length) console.log(i + 1 + ': ' + out.join('  |  '));
    });
}
