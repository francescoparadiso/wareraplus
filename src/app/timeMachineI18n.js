/* WarEra+ — testi della time machine integrata nella mappa (2026-12-24).
   Quelli di prima (tm_*) restano in src/shared/i18n.js. */
import { getLang } from '../shared/i18n.js';

const ORDER = ['en', 'it', 'es', 'de', 'fr', 'nl', 'sv', 'pt', 'ar'];
const D = {
  today: ['Back to today', 'Torna a oggi', 'Volver a hoy', 'Zurück zu heute', 'Revenir à aujourd’hui', 'Terug naar vandaag', 'Tillbaka till idag', 'Voltar a hoje', 'العودة إلى اليوم'],
  loading: ['Loading the history…', 'Carico lo storico…', 'Cargando el historial…', 'Verlauf wird geladen…', 'Chargement de l’historique…', 'Geschiedenis laden…', 'Läser in historiken…', 'A carregar o histórico…', 'جارٍ تحميل السجل…'],
  panel: ['Ranking and details', 'Classifica e dettagli', 'Clasificación y detalles', 'Rangliste und Details', 'Classement et détails', 'Ranglijst en details', 'Ranking och detaljer', 'Classificação e detalhes', 'الترتيب والتفاصيل'],
  nations: ['nations', 'nazioni', 'naciones', 'Nationen', 'nations', 'landen', 'nationer', 'nações', 'دول'],
  moved: ['regions moved in 7 days', 'regioni passate in 7 giorni', 'regiones cambiadas en 7 días', 'Regionen in 7 Tagen gewechselt', 'régions changées en 7 jours', 'regio’s gewisseld in 7 dagen', 'regioner bytte ägare på 7 dagar', 'regiões mudadas em 7 dias', 'مناطق تغيّرت في 7 أيام'],
  battles: ['battles', 'battaglie', 'batallas', 'Schlachten', 'batailles', 'gevechten', 'strider', 'batalhas', 'معارك'],
  regions7: ['regions · last 7 days', 'regioni · ultimi 7 giorni', 'regiones · últimos 7 días', 'Regionen · letzte 7 Tage', 'régions · 7 derniers jours', 'regio’s · laatste 7 dagen', 'regioner · senaste 7 dagarna', 'regiões · últimos 7 dias', 'مناطق · آخر 7 أيام'],
  all: ['Show all {n} nations', 'Mostra tutte le {n} nazioni', 'Mostrar las {n} naciones', 'Alle {n} Nationen zeigen', 'Afficher les {n} nations', 'Toon alle {n} landen', 'Visa alla {n} nationer', 'Mostrar as {n} nações', 'عرض كل الدول ({n})'],
  back: ['Ranking', 'Classifica', 'Clasificación', 'Rangliste', 'Classement', 'Ranglijst', 'Ranking', 'Classificação', 'الترتيب'],
  activity: ['Bars: regions that changed hands each day', 'Barre: regioni passate di mano ogni giorno', 'Barras: regiones que cambiaron de manos cada día', 'Balken: Regionen, die pro Tag den Besitzer wechselten', 'Barres : régions ayant changé de mains chaque jour', 'Balken: regio’s die per dag van eigenaar wisselden', 'Staplar: regioner som bytte ägare varje dag', 'Barras: regiões que mudaram de mãos em cada dia', 'الأعمدة: المناطق التي تغيّر مالكها كل يوم'],
  position: ['Position in time', 'Posizione nel tempo', 'Posición en el tiempo', 'Zeitpunkt', 'Position dans le temps', 'Moment in de tijd', 'Tidpunkt', 'Posição no tempo', 'الموضع الزمني'],
};

export function tmT(key, vars) {
  const row = D[key] || [key];
  let s = row[Math.max(0, ORDER.indexOf(getLang()))] || row[0];
  for (const [k, v] of Object.entries(vars || {})) s = s.split(`{${k}}`).join(String(v));
  return s;
}
