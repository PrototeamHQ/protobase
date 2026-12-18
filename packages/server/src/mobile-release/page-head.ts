/**
 * Fails when the app's page `html` has no `</head>`, spelled exactly so, before the first of which the app's native side
 * adds the API origin as the page loads: a release or binary with such a page would start without one.
 */
export const checkPageHead = (html: string) => {
  if (!html.includes('</head>')) throw new Error('The shell\'s index.html has no </head> for the app to name the API origin in')
}
