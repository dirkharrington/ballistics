'use strict';

const fs = require('fs');
const { TestEnvironment } = require('jest-environment-node');
const puppeteer = require('puppeteer');

class PuppeteerSharedEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    const stateFile = process.env.E2E_STATE_FILE;
    const { wsEndpoint, baseUrl } = JSON.parse(fs.readFileSync(stateFile, 'utf8'));

    this._browser = await puppeteer.connect({ browserWSEndpoint: wsEndpoint });
    this._context = await this._browser.createBrowserContext();
    this._page = await this._context.newPage();

    this.global.browser = this._browser;
    this.global.page = this._page;
    this.global.__E2E_BASE_URL__ = baseUrl;
  }

  async teardown() {
    try {
      if (this._context) {
        await this._context.close();
      }
    } finally {
      if (this._browser) {
        await this._browser.disconnect();
      }
      await super.teardown();
    }
  }
}

module.exports = PuppeteerSharedEnvironment;
