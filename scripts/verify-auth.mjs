// Etape 1 : verifie que les 2 comptes de test peuvent se connecter via Supabase Auth.
// Usage : npm run verify:auth (lit .env localement, aucun secret n'est code en dur).

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  console.error('Erreur : SUPABASE_URL et SUPABASE_ANON_KEY doivent etre definis dans .env');
  process.exit(1);
}

const users = [
  { email: process.env.TEST_USER1_EMAIL, password: process.env.TEST_USER1_PASSWORD },
  { email: process.env.TEST_USER2_EMAIL, password: process.env.TEST_USER2_PASSWORD },
].filter((u) => u.email && u.password);

if (users.length < 2) {
  console.error('Erreur : definis TEST_USER1_* et TEST_USER2_* dans .env');
  process.exit(1);
}

for (const user of users) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: user.email, password: user.password }),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error(`Echec connexion pour ${user.email} (${res.status}):`, data);
    process.exit(1);
  }

  console.log(`Connexion OK : ${data.user.email} | uid=${data.user.id}`);
}
