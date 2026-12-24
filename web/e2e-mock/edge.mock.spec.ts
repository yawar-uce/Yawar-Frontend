import { edgeScenarios } from './edgeScenarios';

edgeScenarios({ origin: 'http://localhost:5173', bakedPolicy: false, open: (page) => ({ page, target: page }) });
