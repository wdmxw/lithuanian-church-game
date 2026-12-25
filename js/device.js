// Chrome, Edge and similar browsers give the phone's model and the exact versions only when asked.
// Safari and Firefox do not have this. Sent with an uploaded result, see the Privacy page.
export async function deviceDetails(browser = globalThis.navigator?.userAgentData) {
  try {
    const { model, platformVersion, fullVersionList = [] } = await browser.getHighEntropyValues(['model', 'platformVersion', 'fullVersionList']);
    const real = fullVersionList.filter((b) => !/not.*brand/i.test(b.brand));
    return { model, version: platformVersion, browser: (real.find((b) => b.brand !== 'Chromium') ?? real[0])?.version };
  } catch { return undefined; }
}
