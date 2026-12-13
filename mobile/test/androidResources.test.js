// Checks of the Android project that no unit test of Java would give: the XML parses, what it refers to exists, and the
// resources say what the app promises (name, icons, splash screen in both themes, colours of the web app).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { ICON_BACKGROUND } from '../../scripts/build-icons.mjs';

const mobile = path.join(import.meta.dirname, '..');
const main = path.join(mobile, 'android', 'app', 'src', 'main');
const res = path.join(main, 'res');
const parser = new (new JSDOM('').window.DOMParser)();

/** An XML file as a document; a file that is not well formed throws (a double hyphen inside a comment is the usual one). */
function parse(file) {
  const document = parser.parseFromString(readFileSync(file, 'utf8'), 'text/xml');
  const error = document.getElementsByTagName('parsererror')[0];
  if (error) throw new Error(`${path.relative(mobile, file)} is not well formed: ${error.textContent}`);
  return document;
}
const files = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? files(path.join(directory, entry.name)).map((name) => path.join(entry.name, name)) : [entry.name]);
const resFiles = files(res);
const xmlFiles = resFiles.filter((name) => name.endsWith('.xml')).map((name) => path.join(res, name));

/** `type/name` of every resource of the project: files by folder (mipmap-hdpi/x.png is mipmap/x) and values by element. */
function definitions() {
  const found = new Set();
  for (const name of resFiles) {
    const [folder, file] = name.split(path.sep);
    const type = folder.split('-')[0];
    if (type === 'values') {
      for (const element of parse(path.join(res, name)).documentElement.children) {
        const kind = element.localName === 'item' ? element.getAttribute('type') : element.localName;
        found.add(`${kind}/${element.getAttribute('name')}`);
      }
    } else {
      found.add(`${type}/${file.replace(/\.[^.]+$/, '')}`);
    }
  }
  return found;
}

/** Every `@type/name` in an XML file, in attributes and in text, except the ones of the Android framework. */
function references(file) {
  const found = [];
  for (const element of parse(file).getElementsByTagName('*')) {
    const values = [...element.attributes].map((attribute) => attribute.value);
    if (element.children.length === 0) values.push(element.textContent.trim());
    for (const value of values) if (/^@[a-z]+\/[\w.]+$/.test(value)) found.push(value.slice(1));
  }
  return found;
}

const style = (document, name) => [...document.getElementsByTagName('style')].find((element) => element.getAttribute('name') === name);
const item = (element, name) => [...element.children].find((child) => child.getAttribute('name') === name)?.textContent;

describe('the manifest', () => {
  const manifest = parse(path.join(main, 'AndroidManifest.xml'));
  const application = manifest.getElementsByTagName('application')[0];
  const activity = manifest.getElementsByTagName('activity')[0];
  const attr = (element, name) => element.getAttributeNS('http://schemas.android.com/apk/res/android', name);

  it('names the app, with its icon and round icon, and the theme of the app', () => {
    expect(attr(application, 'label')).toBe('@string/app_name');
    expect(attr(application, 'icon')).toBe('@mipmap/ic_launcher');
    expect(attr(application, 'roundIcon')).toBe('@mipmap/ic_launcher_round');
    expect(attr(application, 'theme')).toBe('@style/AppTheme');
  });

  it('opts in to the predictive back gesture: the AndroidX dispatcher of Capacitor and of MainActivity handles back', () => {
    expect(attr(application, 'enableOnBackInvokedCallback')).toBe('true');
    expect(readFileSync(path.join(main, 'java', 'ec', 'yawar', 'mobile', 'MainActivity.java'), 'utf8')).toContain('getOnBackPressedDispatcher()');
  });

  it('never closes the app on back: MainActivity sends it to the background and does not finish', () => {
    const activitySource = readFileSync(path.join(main, 'java', 'ec', 'yawar', 'mobile', 'MainActivity.java'), 'utf8');

    expect(activitySource).toContain('moveTaskToBack(true)');
    expect(activitySource).not.toMatch(/\bfinish(AndRemoveTask|Affinity)?\(/);
  });

  it('tells the WebView when the phone loses its network: it does not follow it by itself, so the permission and the callback exist', () => {
    const permissions = [...manifest.getElementsByTagName('uses-permission')].map((element) => attr(element, 'name'));
    const java = path.join(main, 'java', 'ec', 'yawar', 'mobile');
    const availability = readFileSync(path.join(java, 'NetworkAvailability.java'), 'utf8');
    const activitySource = readFileSync(path.join(java, 'MainActivity.java'), 'utf8');

    expect(permissions).toContain('android.permission.ACCESS_NETWORK_STATE');
    expect(availability).toContain('registerDefaultNetworkCallback(this)');
    expect(availability).toContain('setNetworkAvailable(online)');
    expect(availability).toContain('runOnUiThread');
    expect(activitySource).toMatch(/new NetworkAvailability\(this, bridge\.getWebView\(\)\)[\s\S]*networkAvailability\.start\(\)/);
    expect(activitySource).toContain('networkAvailability.stop()');
  });

  it('tells the pages of the app from other ones by scheme and authority, not by a prefix of the address', () => {
    const activitySource = readFileSync(path.join(main, 'java', 'ec', 'yawar', 'mobile', 'MainActivity.java'), 'utf8');

    expect(activitySource).toContain('isAppOrigin(url, bridge.getLocalUrl())');
    expect(activitySource).toContain('getScheme()');
    expect(activitySource).toContain('getAuthority()');
    expect(activitySource).not.toMatch(/startsWith\(bridge\.getLocalUrl\(\)\)/);
  });

  it('lets nothing out in a backup or a device transfer: no backup, and rules that exclude every domain of both', () => {
    expect(attr(application, 'allowBackup')).toBe('false');
    expect(attr(application, 'fullBackupContent')).toBe('false');
    expect(attr(application, 'dataExtractionRules')).toBe('@xml/data_extraction_rules');

    const rules = parse(path.join(res, 'xml', 'data_extraction_rules.xml'));
    const domains = (section) => [...rules.getElementsByTagName(section)[0].children].map((entry) => `${entry.localName}:${entry.getAttribute('domain')}`);
    const everything = ['root', 'file', 'database', 'sharedpref', 'external'].map((domain) => `exclude:${domain}`);
    expect(rules.documentElement.localName).toBe('data-extraction-rules');
    expect(domains('cloud-backup')).toEqual(everything);
    expect(domains('device-transfer')).toEqual(expect.arrayContaining(everything));
    expect(rules.getElementsByTagName('include')).toHaveLength(0);
  });

  it('opens the app with the launch theme, the one of the splash screen', () => {
    expect(attr(activity, 'theme')).toBe('@style/AppTheme.NoActionBarLaunch');
    expect(attr(activity, 'exported')).toBe('true');
  });
});

describe('the plugins', () => {
  it('include the App plugin, which brings the back button to the page, in the Gradle project and in the package', () => {
    const settings = readFileSync(path.join(mobile, 'android', 'capacitor.settings.gradle'), 'utf8');
    const build = readFileSync(path.join(mobile, 'android', 'app', 'capacitor.build.gradle'), 'utf8');
    const manifest = JSON.parse(readFileSync(path.join(mobile, 'package.json'), 'utf8'));

    expect(settings).toContain("include ':capacitor-app'");
    expect(build).toContain("implementation project(':capacitor-app')");
    expect(manifest.dependencies['@capacitor/app']).toMatch(/^8\./);
  });
});

describe('the strings', () => {
  it('call the app Yawar in the default language and in every other one that has strings', () => {
    const names = (file) => Object.fromEntries([...parse(file).getElementsByTagName('string')].map((element) => [element.getAttribute('name'), element.textContent]));

    expect(names(path.join(res, 'values', 'strings.xml')).app_name).toBe('Yawar');
    expect(names(path.join(res, 'values', 'strings.xml')).title_activity_main).toBe('Yawar');
    for (const name of resFiles.filter((file) => /^values-[^/\\]+[/\\]strings\.xml$/.test(file))) {
      expect(names(path.join(res, name)).app_name, name).toBe('Yawar');
    }
  });
});

describe('the resources', () => {
  it('are well formed XML, and everything they refer to exists', () => {
    const defined = definitions();
    const missing = [];
    for (const file of [path.join(main, 'AndroidManifest.xml'), ...xmlFiles]) {
      for (const reference of references(file)) if (!defined.has(reference)) missing.push(`${path.relative(main, file)} -> @${reference}`);
    }

    expect(missing).toEqual([]);
  });

  it('keep nothing of the default Capacitor icon and splash screen', () => {
    expect(resFiles.filter((name) => /(^|[/\\])splash\.png$/.test(name))).toEqual([]);
    expect(existsSync(path.join(res, 'drawable-v24', 'ic_launcher_foreground.xml'))).toBe(false);
    expect(existsSync(path.join(res, 'drawable', 'ic_launcher_background.xml'))).toBe(false);
  });
});

describe('the adaptive icon', () => {
  it('has a background colour, the drop as foreground and the same drop as the monochrome layer, round and square', () => {
    for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      const icon = parse(path.join(res, 'mipmap-anydpi-v26', name)).documentElement;
      const layer = (tag) => icon.getElementsByTagName(tag)[0]?.getAttributeNS('http://schemas.android.com/apk/res/android', 'drawable');

      expect(icon.localName, name).toBe('adaptive-icon');
      expect(layer('background'), name).toBe('@color/ic_launcher_background');
      expect(layer('foreground'), name).toBe('@mipmap/ic_launcher_foreground');
      expect(layer('monochrome'), name).toBe('@mipmap/ic_launcher_foreground');
    }
  });

  it('is on the brand red, with the layers and the legacy icons in all five densities', () => {
    const colour = [...parse(path.join(res, 'values', 'ic_launcher_background.xml')).getElementsByTagName('color')][0];

    expect(colour.textContent).toBe(ICON_BACKGROUND);
    for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      for (const name of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground']) {
        expect(existsSync(path.join(res, `mipmap-${density}`, `${name}.png`)), `${density}/${name}`).toBe(true);
      }
    }
  });
});

describe('the themes', () => {
  const styles = parse(path.join(res, 'values', 'styles.xml'));

  it('give the splash screen the isotype on the colour of the page, and the app theme for what comes after', () => {
    const launch = style(styles, 'AppTheme.NoActionBarLaunch');

    expect(launch.getAttribute('parent')).toBe('Theme.SplashScreen');
    expect(item(launch, 'windowSplashScreenBackground')).toBe('@color/yawar_bg');
    expect(item(launch, 'windowSplashScreenAnimatedIcon')).toBe('@drawable/splash_icon');
    expect(style(styles, item(launch, 'postSplashScreenTheme').replace('@style/', ''))).toBeDefined();
  });

  it('follow day and night, with the colour of the page behind the WebView and the bars', () => {
    const app = style(styles, 'AppTheme');

    expect(app.getAttribute('parent')).toContain('DayNight');
    expect(item(app, 'android:windowBackground')).toBe('@color/yawar_bg');
    expect(item(app, 'android:statusBarColor')).toBe('@color/yawar_bg');
    expect(item(app, 'android:navigationBarColor')).toBe('@color/yawar_bg');
    expect(style(styles, 'AppTheme.NoActionBar').getAttribute('parent')).toBe('AppTheme');
  });

  it('use the --bg of the web app in light and dark, and a lighter mark on the dark one', () => {
    const tokens = readFileSync(path.join(mobile, '..', 'web', 'src', 'tokens.css'), 'utf8');
    const background = (folder) => parse(path.join(res, folder, 'colors.xml')).querySelector('color[name="yawar_bg"]').textContent;
    const mark = (folder) => parse(path.join(res, folder, 'colors.xml')).querySelector('color[name="yawar_mark"]').textContent;
    const light = /:root \{[^}]*?--bg: (#[0-9a-f]{6})/s.exec(tokens)[1];
    const dark = /:root\[data-theme='dark'\] \{[^}]*?--bg: (#[0-9a-f]{6})/s.exec(tokens)[1];

    expect(background('values')).toBe(light);
    expect(background('values-night')).toBe(dark);
    expect(mark('values')).not.toBe(mark('values-night'));
  });
});
