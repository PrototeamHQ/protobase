// One member's page with the app's own call view, driven by the contract test as a person would. The member is `?as=` in
// the page's address, whose query also goes to the function that admits them.
import { createRoot } from 'react-dom/client'
import { Router } from '../../app/router'
import { CallView } from '../call-view'
import { addAllCatalogues } from '../../locale/all-catalogues'

addAllCatalogues()
const root = document.createElement('div')
root.style.height = '100dvh'
document.body.append(root)
createRoot(root).render(
  <Router>
    <CallView url={`/api/functions/meeting${window.location.search}`} leave={{ href: '/left' }} nameOf={(member) => ({ ann: 'Ann Lee', bob: 'Bob Stone' })[member] ?? member} />
  </Router>,
)
