(() => {
  const config = window.TABLETIME_CONFIG || {};
  const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey && !config.supabaseUrl.includes('YOUR_PROJECT'));
  const client = configured && window.supabase
    ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey)
    : null;

  const $ = (selector) => document.querySelector(selector);
  const form = $('#reservationForm');
  const dateInput = $('#date');
  const bookingList = $('#bookingList');
  const emptyState = $('#emptyState');
  const modal = $('#successModal');
  const message = $('#appMessage');
  let currentUser = null;
  let currentProfile = null;
  let messageTimer;

  function localDateString() {
    const today = new Date();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${today.getFullYear()}-${month}-${day}`;
  }

  dateInput.min = localDateString();
  $('#setupNotice').hidden = configured;

  function showMessage(text, type = 'info') {
    clearTimeout(messageTimer);
    message.textContent = text;
    message.className = `app-message ${type}`;
    message.hidden = false;
    messageTimer = setTimeout(() => { message.hidden = true; }, 7000);
  }

  function displayDate(value) {
    const date = new Date(`${value}T00:00:00`);
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  }

  function setRoleLayout() {
    const isAdmin = currentProfile?.role === 'admin';
    $('#accountHeading').textContent = isAdmin ? 'Administrator account' : 'Your TableTime account';
    $('#accountIntro').textContent = isAdmin
      ? 'Review every customer request and update its status from the administrator panel.'
      : 'Your reservation requests are saved to your account. A restaurant team member will update each request after checking availability.';
    $('#roleBadge').textContent = isAdmin ? 'Administrator' : 'Customer';
    $('#bookingsHeading').textContent = isAdmin ? 'All reservations' : 'My bookings';
    $('#bookingsEyebrow').textContent = isAdmin ? 'Administrator panel' : 'Reservation history';
  }

  async function renderBookings() {
    bookingList.replaceChildren();
    if (!currentUser) {
      emptyState.textContent = 'Sign in to view your reservations.';
      emptyState.hidden = false;
      return;
    }

    emptyState.textContent = 'Loading reservations…';
    emptyState.hidden = false;
    let query = client.from('reservations').select('id, user_id, customer_name, contact_phone, reservation_date, reservation_time, guest_count, seating_preference, special_request, status, created_at').order('created_at', { ascending: false });
    if (currentProfile?.role !== 'admin') query = query.eq('user_id', currentUser.id);
    const { data, error } = await query;
    if (error) {
      emptyState.textContent = 'Could not load reservations. Please try again.';
      showMessage(error.message, 'error');
      return;
    }
    if (!data?.length) {
      emptyState.textContent = currentProfile?.role === 'admin' ? 'There are no reservations yet.' : 'No reservation yet. Use the form above to make one.';
      return;
    }

    emptyState.hidden = true;
    const isAdmin = currentProfile?.role === 'admin';
    for (const booking of data) {
      const card = document.createElement('article');
      card.className = 'booking';
      const detail = document.createElement('div');
      detail.className = 'booking-details';
      const title = document.createElement('h3');
      title.textContent = `${booking.customer_name} · ${booking.guest_count >= 7 ? '7+' : booking.guest_count} guest${booking.guest_count === 1 ? '' : 's'}`;
      detail.append(title);
      const summary = document.createElement('p');
      summary.textContent = `${displayDate(booking.reservation_date)} at ${booking.reservation_time} · ${booking.seating_preference}`;
      detail.append(summary);
      if (isAdmin) {
        const contact = document.createElement('p');
        contact.textContent = `Customer contact: ${booking.contact_phone}`;
        detail.append(contact);
      }
      if (booking.special_request) {
        const request = document.createElement('p');
        request.textContent = `Special request: ${booking.special_request}`;
        detail.append(request);
      }
      const actions = document.createElement('div');
      actions.className = 'booking-actions';
      if (isAdmin) {
        const status = document.createElement('select');
        status.className = 'status-select';
        status.setAttribute('aria-label', `Update status for ${booking.customer_name}'s reservation`);
        for (const value of ['pending', 'confirmed', 'cancelled']) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = value;
          option.selected = booking.status === value;
          status.append(option);
        }
        status.addEventListener('change', () => updateStatus(booking.id, status.value, status));
        actions.append(status);
      } else {
        const badge = document.createElement('span');
        badge.className = `badge ${booking.status}`;
        badge.textContent = booking.status;
        actions.append(badge);
      }
      card.append(detail, actions);
      bookingList.append(card);
    }
  }

  async function loadProfile(user) {
    const { data, error } = await client.from('profiles').select('full_name, role').eq('id', user.id).single();
    if (error) throw error;
    return data;
  }

  async function applySession(session) {
    currentUser = session?.user || null;
    currentProfile = null;
    const signedIn = Boolean(currentUser);
    $('#signedOutPanel').hidden = signedIn;
    $('#signedInPanel').hidden = !signedIn;
    $('#logoutButton').hidden = !signedIn;
    $('#accountNav').hidden = signedIn;
    $('#signinPrompt').hidden = signedIn;
    form.hidden = !signedIn;
    $('#refreshBookings').hidden = !signedIn;

    if (!signedIn) {
      $('#signedInName').textContent = '';
      $('#signedInEmail').textContent = '';
      setRoleLayout();
      await renderBookings();
      return;
    }

    $('#signedInEmail').textContent = currentUser.email || '';
    try {
      currentProfile = await loadProfile(currentUser);
      $('#signedInName').textContent = currentProfile.full_name || currentUser.user_metadata?.full_name || 'Customer';
      setRoleLayout();
      $('#customerName').value = currentProfile.full_name || currentUser.user_metadata?.full_name || '';
      await renderBookings();
    } catch (error) {
      showMessage(`Could not load your account profile: ${error.message}`, 'error');
      await renderBookings();
    }
  }

  async function updateStatus(id, status, control) {
    control.disabled = true;
    const { error } = await client.from('reservations').update({ status }).eq('id', id);
    control.disabled = false;
    if (error) {
      showMessage(`Status was not updated: ${error.message}`, 'error');
      await renderBookings();
      return;
    }
    showMessage(`Reservation marked ${status}.`, 'success');
  }

  $('#loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!client) return showMessage('Complete the Supabase setup first. See the README file.', 'error');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const { error } = await client.auth.signInWithPassword({ email: data.email.trim(), password: data.password });
    if (error) showMessage(error.message, 'error');
    else { event.currentTarget.reset(); showMessage('You are signed in.', 'success'); }
  });

  $('#signupForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!client) return showMessage('Complete the Supabase setup first. See the README file.', 'error');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const { data: result, error } = await client.auth.signUp({
      email: data.email.trim(),
      password: data.password,
      options: { data: { full_name: data.fullName.trim() }, emailRedirectTo: window.location.origin }
    });
    if (error) showMessage(error.message, 'error');
    else {
      event.currentTarget.reset();
      if (result.session) showMessage('Account created. You are signed in.', 'success');
      else showMessage('Account created. Check your email to confirm it, then sign in.', 'success');
    }
  });

  $('#logoutButton').addEventListener('click', async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) showMessage(error.message, 'error');
    else showMessage('You are signed out.', 'success');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!client || !currentUser) return showMessage('Sign in before requesting a reservation.', 'error');
    const data = Object.fromEntries(new FormData(form));
    const guestCount = Number(data.guests);
    if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 7) return showMessage('Choose a valid number of guests.', 'error');
    const reservation = {
      user_id: currentUser.id,
      customer_name: data.customerName.trim(),
      contact_phone: data.phone.trim(),
      reservation_date: data.date,
      reservation_time: data.time,
      guest_count: guestCount,
      seating_preference: data.preference,
      special_request: data.request.trim() || null
    };
    const { error } = await client.from('reservations').insert(reservation);
    if (error) return showMessage(`Reservation could not be saved: ${error.message}`, 'error');
    $('#confirmationText').textContent = `${reservation.customer_name}, your request for ${guestCount >= 7 ? '7 or more' : guestCount} guest${guestCount === 1 ? '' : 's'} on ${displayDate(reservation.reservation_date)} at ${reservation.reservation_time} has been received. The restaurant will review availability.`;
    form.reset();
    $('#customerName').value = currentProfile?.full_name || currentUser.user_metadata?.full_name || '';
    dateInput.min = localDateString();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    await renderBookings();
  });

  $('#refreshBookings').addEventListener('click', renderBookings);
  $('#closeModal').addEventListener('click', () => { modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); });
  modal.addEventListener('click', (event) => { if (event.target === modal) $('#closeModal').click(); });

  if (client) {
    client.auth.onAuthStateChange((_event, session) => {
      queueMicrotask(() => applySession(session));
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) showMessage(error.message, 'error');
      return applySession(data?.session || null);
    });
  } else {
    $('#signedOutPanel').hidden = false;
    $('#signinPrompt').hidden = false;
    emptyState.textContent = 'Connect the Supabase project to enable accounts and reservations.';
  }
})();
