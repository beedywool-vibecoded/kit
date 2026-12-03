// The app the kit's own tests run: what an app's src/app.ts looks like.
import { defineApp } from '../../src/index.ts';

export const APP = defineApp({ appId: 'template', appName: 'Template' });
