import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import { defineBoot } from '#q-app';

export default defineBoot(async () => {
  // The canvas can only draw with fonts that are already loaded.
  await Promise.allSettled([document.fonts.load('600 20px "Figtree Variable"'), document.fonts.load('800 20px "Bricolage Grotesque Variable"')]);
});
