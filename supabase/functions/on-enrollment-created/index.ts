// Etape 4 : Fonction Serverless (Supabase Edge Function - Deno)
// Declenchee par Database Webhook lors d'un INSERT dans public.enrollments.
// Regle metier : refuse l'inscription si le cours est complet, sinon confirme et envoie un e-mail (Resend ou logs).

import { createClient } from 'npm:@supabase/supabase-js@2';

interface WebhookPayload {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  table: string;
  schema: string;
  record: {
    id: string;
    student_id: string;
    course_id: string;
    status: string;
  } | null;
}

async function sendConfirmationEmail({
  to,
  studentName,
  courseCode,
  courseTitle,
}: {
  to: string;
  studentName: string;
  courseCode: string;
  courseTitle: string;
}) {
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('RESEND_FROM') || 'onboarding@resend.dev';
  const subject = `Confirmation d'inscription : ${courseCode} - ${courseTitle}`;
  const html = `<p>Bonjour ${studentName},</p><p>Votre inscription au cours <strong>${courseCode} (${courseTitle})</strong> est confirmee.</p>`;

  if (!resendApiKey) {
    console.log(
      `[EMAIL SIMULE / LOGS] Destinataire=${to} | Sujet="${subject}" | Statut=ENVOYE`
    );
    return { mode: 'log', sent: true };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [to], subject, html }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.warn(`[EMAIL RESEND ERREUR ${res.status}] ${errText}`);
    return { mode: 'resend', sent: false, detail: errText };
  }

  const data = await res.json();
  console.log(`[EMAIL RESEND ENVOYE] Destinataire=${to} | id=${data.id}`);
  return { mode: 'resend', sent: true, id: data.id };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const expectedSecret = Deno.env.get('WEBHOOK_SECRET');
  if (expectedSecret && req.headers.get('x-webhook-secret') !== expectedSecret) {
    return new Response(JSON.stringify({ error: 'Unauthorized webhook' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const payload = (await req.json()) as WebhookPayload;
  if (payload.type !== 'INSERT' || payload.table !== 'enrollments' || !payload.record) {
    return new Response(JSON.stringify({ ignored: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase env vars' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const enrollment = payload.record;

  const [{ data: course, error: courseErr }, { data: student, error: studentErr }] =
    await Promise.all([
      supabase
        .from('courses')
        .select('id, code, title, capacity')
        .eq('id', enrollment.course_id)
        .single(),
      supabase
        .from('students')
        .select('id, email, full_name')
        .eq('id', enrollment.student_id)
        .single(),
    ]);

  if (courseErr || !course || studentErr || !student) {
    console.error('[ERREUR] Cours ou etudiant introuvable', { courseErr, studentErr });
    return new Response(JSON.stringify({ error: 'Course or student not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { count: confirmedCount, error: countErr } = await supabase
    .from('enrollments')
    .select('id', { count: 'exact', head: true })
    .eq('course_id', course.id)
    .eq('status', 'confirmed');

  if (countErr) {
    console.error('[ERREUR] Comptage impossible', countErr);
    return new Response(JSON.stringify({ error: countErr.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const currentCount = confirmedCount ?? 0;
  console.log(
    `[EVENEMENT INSERT] enrollment=${enrollment.id} | etudiant=${student.email} | cours=${course.code} (${currentCount}/${course.capacity})`
  );

  // Regle metier : refuser l'inscription si le cours est complet
  if (currentCount >= course.capacity) {
    await supabase
      .from('enrollments')
      .update({ status: 'rejected', rejection_reason: 'Cours complet' })
      .eq('id', enrollment.id);

    console.log(
      `[REFUS COURS COMPLET] ${student.email} refuse sur ${course.code} (${currentCount}/${course.capacity})`
    );

    return new Response(
      JSON.stringify({ status: 'rejected', reason: 'Cours complet' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const newCount = currentCount + 1;
  await Promise.all([
    supabase
      .from('enrollments')
      .update({ status: 'confirmed', rejection_reason: null })
      .eq('id', enrollment.id),
    supabase
      .from('courses')
      .update({ confirmed_count: newCount })
      .eq('id', course.id),
  ]);

  const mailResult = await sendConfirmationEmail({
    to: student.email,
    studentName: student.full_name,
    courseCode: course.code,
    courseTitle: course.title,
  });

  console.log(
    `[CONFIRMATION] ${student.email} inscrit a ${course.code} (${newCount}/${course.capacity})`
  );

  return new Response(
    JSON.stringify({ status: 'confirmed', confirmedCount: newCount, mail: mailResult }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
