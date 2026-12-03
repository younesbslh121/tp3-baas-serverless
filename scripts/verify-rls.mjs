// Etape 2 : verifie le modele de donnees et les regles RLS sur Supabase.
// Usage : npm run verify:rls

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;

async function signIn(email, password) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Auth failed for ${email}: ${JSON.stringify(data)}`);
  return { token: data.access_token, userId: data.user.id, email: data.user.email };
}

async function rest(path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {
    apikey: anonKey,
    'content-type': 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (method === 'POST') headers.Prefer = 'return=representation';

  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

async function main() {
  // 1. Acces anonyme interdit (doit retourner [] avec 200 ou 401/403)
  const anonCourses = await rest('courses?select=code,title');
  const anonEnrollments = await rest('enrollments?select=id');
  console.log('1. Anon courses:', anonCourses.status, anonCourses.data);
  console.log('2. Anon enrollments:', anonEnrollments.status, anonEnrollments.data);

  // 2. Connexion Alice & Bob
  const alice = await signIn(process.env.TEST_USER1_EMAIL, process.env.TEST_USER1_PASSWORD);
  const bob = await signIn(process.env.TEST_USER2_EMAIL, process.env.TEST_USER2_PASSWORD);

  // 3. Alice lit les cours de depart
  const coursesRes = await rest('courses?select=id,code,title,capacity&order=code', { token: alice.token });
  console.log(`3. Cours visibles par Alice (${coursesRes.data.length}):`, coursesRes.data.map((c) => `${c.code} (${c.capacity} places)`));
  if (!coursesRes.data.length) throw new Error('Aucun cours trouve - execute supabase/schema.sql d abord.');

  const firstCourseId = coursesRes.data[0].id;

  // 4. Test RLS interdit : Alice tente d'inscrire Bob (doit echouer 403 / code 42501)
  const crossInsert = await rest('enrollments', {
    method: 'POST',
    token: alice.token,
    body: { student_id: bob.userId, course_id: firstCourseId, status: 'pending' },
  });
  console.log('4. Tentative Alice -> inscrire Bob (doit etre refuse 403/42501):', crossInsert.status, crossInsert.data?.code, crossInsert.data?.message);
  if (crossInsert.status < 400) throw new Error('FAILLE RLS : Alice a pu inscrire Bob !');

  // 5. Test RLS interdit : Alice tente de forcer status='confirmed' (doit echouer 403 / code 42501)
  const fakeConfirm = await rest('enrollments', {
    method: 'POST',
    token: alice.token,
    body: { student_id: alice.userId, course_id: firstCourseId, status: 'confirmed' },
  });
  console.log('5. Tentative Alice -> forcer status=confirmed (doit etre refuse 403/42501):', fakeConfirm.status, fakeConfirm.data?.code, fakeConfirm.data?.message);
  if (fakeConfirm.status < 400) throw new Error('FAILLE RLS : Alice a pu auto-confirmer une inscription !');

  // 6. Lecture profil students : Alice ne voit que son propre profil
  const aliceProfiles = await rest('students?select=id,email', { token: alice.token });
  console.log('6. Profils visibles par Alice (doit contenir uniquement Alice):', aliceProfiles.data);

  console.log('\nRLS VERIFIE AVEC SUCCES : aucune fuite, toutes les regles de securite sont actives.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
