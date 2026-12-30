// The app and the pages of the gateway share these texts. The English text is the key.
import languages from '../../../gateway/texts/languages.json';
import es from '../../../gateway/texts/es.json';
import fr from '../../../gateway/texts/fr.json';
import hi from '../../../gateway/texts/hi.json';
import id from '../../../gateway/texts/id.json';
import ko from '../../../gateway/texts/ko.json';
import ptBR from '../../../gateway/texts/pt-BR.json';
import zhHans from '../../../gateway/texts/zh-Hans.json';
import zhHant from '../../../gateway/texts/zh-Hant.json';
import { firstLanguage } from './protocol';

export { languages };
export type Language = keyof typeof languages;
export const texts: Record<Language, Record<string, string>> = {
  en: {}, id, es, fr, 'pt-BR': ptBR, hi, ko, 'zh-Hans': zhHans, 'zh-Hant': zhHant,
};
export const languageFor = (tags: string[]) => firstLanguage(tags, Object.keys(languages)) as Language;
