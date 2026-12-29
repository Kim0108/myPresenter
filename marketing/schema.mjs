// Facts about the app for search engines, in schema.org terms. They repeat what the page shows and add nothing to it.
import { repository } from './addresses.mjs'
import { pictureOf, translate } from './languages.mjs'
import { origin } from './preview.mjs'

const licence = 'https://www.gnu.org/licenses/gpl-3.0.html'
export const organization = { '@type': 'Organization', '@id': origin + '/#gkbj', name: 'GKBJ Taman Kencana', url: origin + '/mission/', logo: origin + '/assets/icon-256.png' }

export const appSchema = ({ lang, description, home, download, version, help, features }) => ({
  '@type': 'SoftwareApplication', '@id': origin + '/#app', name: 'myPresenter', url: home, description, inLanguage: ['en', 'id'],
  applicationCategory: 'MultimediaApplication', applicationSubCategory: translate(lang)('Aplikasi presentasi gereja', 'Church presentation software'),
  operatingSystem: 'Windows 10, Windows 11, macOS 13 or later', isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, license: licence,
  ...(download && { downloadUrl: download, softwareVersion: version }), softwareHelp: { '@type': 'CreativeWork', url: help }, featureList: features,
  image: `${origin}/assets/social-${pictureOf(lang)}.jpg`, screenshot: `${origin}/assets/features/live-${pictureOf(lang)}.webp`, sameAs: repository, publisher: { '@id': organization['@id'] },
  subjectOf: { '@type': 'SoftwareSourceCode', name: 'myPresenter', codeRepository: repository, license: licence }
})

export const faqSchema = (rows, url) => ({ '@type': 'FAQPage', '@id': url + '#panduan', mainEntity: rows.map(([name, text]) => ({ '@type': 'Question', name,
  acceptedAnswer: { '@type': 'Answer', text: text.replace(/href="([/#][^"]*)"/g, (_, to) => `href="${to[0] === '#' ? url + to : origin + to}"`) } })) })
