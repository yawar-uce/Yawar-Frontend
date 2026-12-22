import { edgeScenarios } from '../../web/e2e-mock/edgeScenarios';

// The bundle of the Android app in the profile of a phone. It has no silent check, so each scenario signs in first.
edgeScenarios({
  origin: 'http://localhost:4174',
  bakedPolicy: true,
  open: (page) => ({ page, target: page }),
  signIn: (page) => page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click(),
});
