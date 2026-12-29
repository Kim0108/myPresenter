// Every address of the site and of the apps beside it, in one place.
export const pages = { id: ['/id/', '/id/misi/'], en: ['/', '/mission/'] }
// The real operator app with a real booth and sample data: tools/demo/public. It is not a page of this site.
export const demo = '/try/'
export const downloadPages = { id: '/id/download/', en: '/download/' }
export const featurePages = { id: '/id/fitur/', en: '/features/' }
export const guideHome = { id: '/id/panduan/', en: '/guide/' }
export const comparePages = { id: '/id/perbandingan/', en: '/compare/' }
export const remotePages = { id: '/id/remote/', en: '/remote/' }
export const repository = 'https://github.com/blackshrub/myPresenter'
export const app = 'https://access.mypresenter.app/'
export const plan = 'https://plan.mypresenter.app/'
export const remote = 'https://remote.mypresenter.app/'
export const planStores = { android: 'https://play.google.com/store/apps/details?id=org.gkbj.myplan', ios: 'https://apps.apple.com/app/id6847911756' }
export const remoteStores = { android: 'https://play.google.com/store/apps/details?id=org.gkbj.presenter.remote', ios: 'https://apps.apple.com/app/id6848158462' }
// Every app beside the desktop app: where it opens in a browser, and its two stores.
export const apps = [
  { name: 'myPresenter', web: app },
  { name: 'myPlan', web: plan, ...planStores },
  { name: 'myPresenter Remote', web: remote, ...remoteStores }
]
