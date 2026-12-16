// One address to share: French browsers go to the French page, unless English was asked for.
if (/^fr\b/i.test(navigator.language) && !location.search.includes('en')) location.replace('fr/');
