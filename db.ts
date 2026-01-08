
import Dexie, { Table } from 'dexie';
import { TranslationRecord } from './types';

const dbInstance = new Dexie('LinguoSyncDB');

dbInstance.version(1).stores({
  translations: '++id, [sourceText+sourceLang+targetLang], timestamp'
});

export const db = {
  translations: dbInstance.table<TranslationRecord>('translations'),

  async findCachedTranslation(text: string, from: string, to: string) {
    return await this.translations
      .where('[sourceText+sourceLang+targetLang]')
      .equals([text.trim().toLowerCase(), from, to])
      .first();
  },

  async findManyCached(words: string[], from: string, to: string) {
    const results = await this.translations
      .where('[sourceText+sourceLang+targetLang]')
      .anyOf(words.map(w => [w.trim().toLowerCase(), from, to]))
      .toArray();
    
    const map = new Map<string, string>();
    results.forEach(r => map.set(r.sourceText.toLowerCase(), r.translatedText));
    return map;
  },

  async saveTranslation(record: TranslationRecord) {
    const normalizedRecord = {
      ...record,
      sourceText: record.sourceText.trim().toLowerCase()
    };
    
    const existing = await this.findCachedTranslation(record.sourceText, record.sourceLang, record.targetLang);
    if (!existing) {
      return await this.translations.add(normalizedRecord);
    }
    return existing.id;
  },

  async getRecentHistory(limit = 10) {
    return await this.translations
      .orderBy('timestamp')
      .reverse()
      .limit(limit)
      .toArray();
  },

  async clearHistory() {
    return await this.translations.clear();
  }
};
