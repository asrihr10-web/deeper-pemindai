/*
 * Pemindai DEEPER: halaman berkamera di luar Apps Script.
 * Dibuka dari aplikasi (tombol "Mulai pindai di kelas" / "Buka pemindai kamera") dengan alamat:
 *   …/index.html#api=<URL web app>&token=<sesi>&mode=kartu|gerbang&tes=<id>
 * Token tidak dikirim ke GitHub (bagian # tidak ikut terkirim) dan langsung dihapus dari alamat.
 * Semua data tetap di Apps Script; halaman ini hanya memanggil aksi pemindai lewat doPost.
 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const HURUF = ['A', 'B', 'C', 'D'];

  // ---------- Sesi dari aplikasi ----------
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('token')) {
    sessionStorage.setItem('deeper_pemindai', JSON.stringify({ api: hash.get('api'), token: hash.get('token'), mode: hash.get('mode') || 'gerbang', tes: hash.get('tes') || '' }));
    history.replaceState(null, '', location.pathname + location.search);
  }
  const SESI = JSON.parse(sessionStorage.getItem('deeper_pemindai') || 'null');

  function toast(t) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d);
    setTimeout(() => d.remove(), 3200);
  }
  async function panggil(aksi, data) {
    const r = await fetch(SESI.api, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ aksi: aksi, token: SESI.token, data: data || {} }) });
    const j = await r.json();
    if (!j.ok) {
      if (j.galat === 'SESI_HABIS') throw new Error('Sesi habis. Tutup halaman ini lalu buka lagi dari aplikasi.');
      throw new Error(j.galat);
    }
    return j.data;
  }
  function bunyi(baik) {
    try {
      const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
      o.frequency.value = baik ? 880 : 220; o.connect(g); g.connect(a.destination); g.gain.value = 0.08; o.start(); o.stop(a.currentTime + (baik ? 0.12 : 0.3));
    } catch (e) { /* tanpa suara */ }
    if (navigator.vibrate) navigator.vibrate(baik ? 60 : [80, 60, 80]);
  }
  function bawah(html) { const b = $('#bawah'); b.innerHTML = html || ''; b.hidden = !html; }

  // ---------- Kamera ----------
  const kamera = { aliran: null, video: null, jalan: false };
  async function nyalakanKamera(video) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Peramban ini tidak mendukung kamera. Pakai Chrome atau Safari terbaru.');
    kamera.aliran = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    video.srcObject = kamera.aliran; video.setAttribute('playsinline', ''); video.muted = true;
    await video.play();
    kamera.video = video; kamera.jalan = true;
  }
  function matikanKamera() {
    kamera.jalan = false;
    if (kamera.aliran) kamera.aliran.getTracks().forEach(t => t.stop());
    kamera.aliran = null;
  }
  window.addEventListener('pagehide', matikanKamera);

  // ---------- Mulai ----------
  async function mulai() {
    if (!SESI || !SESI.api || !/^https:\/\/script\.google(usercontent)?\.com\//.test(SESI.api)) {
      $('#isi').innerHTML = '<div class="papan"><h1>Buka dari aplikasi</h1><p class="redup">Halaman ini dibuka lewat tombol pemindai di aplikasi DEEPER sekolah (menu Absen gerbang atau Tes dan asesmen), supaya akun Anda ikut terbawa.</p></div>';
      $('#sekolah').textContent = '';
      return;
    }
    try {
      const s = await panggil('pemindai.siapa');
      $('#sekolah').textContent = s.sekolah; $('#pengguna').textContent = s.nama;
      if (SESI.mode === 'kartu') await modeKartu(); else await modeGerbang();
    } catch (e) {
      $('#isi').innerHTML = `<div class="galat"><b>Tidak bisa memuat</b><p>${esc(e.message)}</p></div>`;
    }
  }

  // ================= ABSEN GERBANG (QR kartu absen) =================
  async function modeGerbang() {
    $('#judul').textContent = 'Absen gerbang';
    const d = await panggil('gerbang.awal', {});
    const G = { jenis: d.usulJenis || 'MASUK', terakhir: '', waktu: 0, sibuk: false, terbaru: (d.terbaru || []).slice(), detektor: null };
    $('#isi').innerHTML = `<div class="papan"><div class="ruas" role="group" aria-label="Jenis"><button data-j="MASUK">Masuk</button><button data-j="PULANG">Pulang</button></div>
        <div class="hasil" id="hasil"><b>Siap memindai</b><span class="redup kecil">Arahkan kamera ke QR kartu siswa.</span></div>
        <div class="kamera"><video id="video"></video><div class="mati" id="mati">Kamera belum menyala</div><span class="ket" id="ket" hidden>Arahkan QR ke tengah layar</span></div></div>
      <div class="papan"><h2>Baru dipindai</h2><div class="daftar" id="terbaru"></div></div>`;
    const jenis = () => document.querySelectorAll('[data-j]').forEach(b => b.setAttribute('aria-pressed', b.dataset.j === G.jenis));
    document.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { G.jenis = b.dataset.j; jenis(); });
    jenis();
    const gambar = () => {
      $('#terbaru').innerHTML = G.terbaru.slice(0, 15).map((t, i) => `<div class="item"><div class="isi"><b>${esc(t.nama)}</b><span class="redup kecil">${esc(t.rombel)} · ${t.jenis === 'PULANG' ? 'Pulang' : 'Masuk'} ${esc(t.waktu)}</span></div>
        ${t.siswaId ? `<button class="tombol kedua" data-batal="${i}">Batalkan</button>` : ''}</div>`).join('') || '<p class="redup kecil">Belum ada.</p>';
      document.querySelectorAll('[data-batal]').forEach(b => b.onclick = async () => {
        const t = G.terbaru[+b.dataset.batal];
        try { const r = await panggil('gerbang.batal', { siswaId: t.siswaId, jenis: t.jenis }); G.terbaru.splice(+b.dataset.batal, 1); gambar(); toast(r.pesan); } catch (e) { toast(e.message); }
      });
    };
    gambar();
    const tampil = (kelas, judul, ket) => { const h = $('#hasil'); h.className = 'hasil ' + kelas; h.innerHTML = `<b>${esc(judul)}</b><span class="kecil">${esc(ket)}</span>`; };
    async function kirim(kode) {
      const now = Date.now();
      if (G.sibuk || (kode === G.terakhir && now - G.waktu < 4000)) return;
      G.sibuk = true; G.terakhir = kode; G.waktu = now;
      try {
        const r = await panggil('gerbang.pindai', { kode: kode, jenis: G.jenis });
        const baik = r.status === 'BARU';
        bunyi(baik);
        tampil(baik ? (r.terlambat || r.pulangAwal ? 'sudah' : 'ok') : 'sudah', r.siswa.nama + ' · ' + r.siswa.rombel, r.pesan);
        if (baik) { G.terbaru.unshift({ siswaId: r.siswa.id, nama: r.siswa.nama, rombel: r.siswa.rombel, jenis: r.jenis, waktu: r.waktu }); gambar(); }
      } catch (e) { bunyi(false); tampil('gagal', 'Tidak tercatat', e.message); }
      G.sibuk = false;
    }
    bawah('<button class="tombol penuh" id="tbKamera">Nyalakan kamera</button>');
    const kanvas = document.createElement('canvas'), ctx = kanvas.getContext('2d', { willReadFrequently: true });
    async function putar() {
      if (!kamera.jalan) return;
      const v = kamera.video;
      if (v.readyState >= 2) {
        try {
          let kode = null;
          if (G.detektor) { const xs = await G.detektor.detect(v); if (xs.length) kode = xs[0].rawValue; }
          else if (window.jsQR) {
            const w = Math.min(v.videoWidth, 960), h = Math.round(v.videoHeight * w / v.videoWidth);
            kanvas.width = w; kanvas.height = h; ctx.drawImage(v, 0, 0, w, h);
            const q = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
            if (q) kode = q.data;
          }
          if (kode) await kirim(kode);
        } catch (e) { /* bingkai berikutnya */ }
      }
      setTimeout(() => requestAnimationFrame(putar), 120);
    }
    $('#tbKamera').onclick = async () => {
      if (kamera.jalan) { matikanKamera(); $('#mati').hidden = false; $('#ket').hidden = true; $('#tbKamera').textContent = 'Nyalakan kamera'; return; }
      try {
        if ('BarcodeDetector' in window) { try { const f = await window.BarcodeDetector.getSupportedFormats(); if (f.indexOf('qr_code') >= 0) G.detektor = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { G.detektor = null; } }
        await nyalakanKamera($('#video'));
        $('#mati').hidden = true; $('#ket').hidden = false; $('#tbKamera').textContent = 'Matikan kamera';
        putar();
      } catch (e) { tampil('gagal', 'Kamera tidak bisa dipakai', e.name === 'NotAllowedError' ? 'Izinkan kamera untuk halaman ini di pengaturan peramban.' : e.message); }
    };
  }

  // ================= TES KARTU (pola A/B/C/D) =================
  /** Huruf jawaban dari arah sisi atas penanda di gambar (sudut 0 = huruf A di atas). */
  function hurufDariSudut(c) {
    const t = Math.atan2(c[1].y - c[0].y, c[1].x - c[0].x) * 180 / Math.PI;
    const k = ((Math.round(t / 90) % 4) + 4) % 4;
    return ['A', 'D', 'C', 'B'][k];
  }
  window.__hurufDariSudut = hurufDariSudut;

  async function modeKartu() {
    $('#judul').textContent = 'Tes kartu';
    const d = await panggil('tes.kartuKelas', { tesId: SESI.tes });
    const K = { rombel: null, no: 0, jawab: {}, calon: {}, ubah: false, tampilKunci: false, detektor: new window.AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12' }) };
    const pilihRombel = id => {
      K.rombel = d.rombel.find(r => r.id === id) || d.rombel[0];
      K.jawab = {};
      d.soal.forEach(q => { K.jawab[q.id] = {}; });
      K.rombel.siswa.forEach(s => Object.keys(s.jawaban || {}).forEach(qid => { if (K.jawab[qid]) K.jawab[qid][s.id] = s.jawaban[qid]; }));
      K.perNomor = {}; K.rombel.siswa.forEach(s => { K.perNomor[s.nomor] = s; });
      K.no = Math.max(0, d.soal.findIndex(q => Object.keys(K.jawab[q.id]).length < K.rombel.siswa.length));
      layarSoal();
    };
    function layarPilihKelas() {
    $('#isi').innerHTML = `<div class="papan"><h1>${esc(d.tes.judul)}</h1><p class="redup">${esc(d.tes.mapel)} kelas ${esc(d.tes.tingkat)} · ${d.soal.length} soal</p>
      <label class="bidang"><span>Kelas yang sedang tes</span><select id="pRombel">${d.rombel.map(r => `<option value="${esc(r.id)}">${esc(r.nama)} (${r.siswa.length} siswa)</option>`).join('')}</select></label></div>`;
    bawah('<button class="tombol penuh" id="tbMulai">Mulai</button>');
    $('#tbMulai').onclick = () => pilihRombel($('#pRombel').value);
    }

    function layarSoal() {
      const q = d.soal[K.no];
      $('#isi').innerHTML = `<div class="papan"><div class="soal-no"><span class="no">${q.no}</span><div><b>${esc(d.tes.judul)}</b><div class="redup kecil">Kelas ${esc(K.rombel.nama)} · soal ${K.no + 1} dari ${d.soal.length} · ${q.tipe === 'BS' ? 'A = Benar, B = Salah' : 'pilihan ganda'}</div></div></div>
          <div class="soal-teks">${esc(q.teks)}</div>
          ${q.tipe === 'PG' ? `<div class="opsi">${q.opsi.map((o, i) => `<span data-opsi="${HURUF[i]}"><b>${HURUF[i]}.</b> ${esc(o)}</span>`).join('')}</div>` : ''}</div>
        <div class="kamera"><video id="video"></video><canvas id="lapis"></canvas><div class="mati" id="mati">Tekan "Nyalakan kamera", lalu sapu kelas perlahan dari depan.</div><span class="ket" id="ket" hidden>Sapu perlahan; kotak hijau = sudah terbaca</span></div>
        <div class="papan" style="margin-top:12px"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 style="margin:0"><span id="nAda">0</span> dari ${K.rombel.siswa.length} siswa terbaca</h2>
            <button class="tombol kedua" id="tbKunci" style="padding:8px 12px;font-size:13px">Tampilkan kunci</button></div>
          <div class="hitung" id="hitung"></div><div class="kisi-siswa" id="kisi"></div><p class="belum" id="belum"></p></div>`;
      K.pindai = false;
      bawah(`<button class="tombol kedua" id="tbKamera">${kamera.aliran ? 'Pindai soal ' + q.no : 'Nyalakan kamera'}</button>${K.no > 0 ? '<button class="tombol kedua" id="tbMundur">Soal sebelumnya</button>' : ''}<button class="tombol" id="tbLanjut">${K.no < d.soal.length - 1 ? 'Simpan, soal berikutnya' : 'Simpan dan selesai'}</button>`);
      ringkas();
      $('#tbKunci').onclick = () => { K.tampilKunci = !K.tampilKunci; $('#tbKunci').textContent = K.tampilKunci ? 'Sembunyikan kunci' : 'Tampilkan kunci'; ringkas(); };
      // Pindai baru berjalan setelah guru menekan tombol, supaya kartu yang masih terangkat dari soal sebelumnya tidak ikut terbaca.
      $('#tbKamera').onclick = async () => {
        if (kamera.jalan) {
          K.pindai = !K.pindai;
          $('#tbKamera').textContent = K.pindai ? 'Jeda' : 'Lanjut pindai';
          $('#ket').textContent = K.pindai ? 'Sapu perlahan; kotak hijau = sudah terbaca' : 'Jeda. Tekan "Lanjut pindai".';
          return;
        }
        try { await nyalakanKamera($('#video')); K.pindai = true; $('#mati').hidden = true; $('#ket').hidden = false; $('#tbKamera').textContent = 'Jeda'; putarKartu(); }
        catch (e) { toast(e.name === 'NotAllowedError' ? 'Izinkan kamera untuk halaman ini di pengaturan peramban.' : e.message); }
      };
      if ($('#tbMundur')) $('#tbMundur').onclick = async () => { await simpan(); K.no--; layarSoal(); nyalakanLagi(); };
      $('#tbLanjut').onclick = async () => {
        const ok = await simpan();
        if (!ok) return;
        if (K.no < d.soal.length - 1) { K.no++; layarSoal(); nyalakanLagi(); }
        else { matikanKamera(); layarSelesai(); }
      };
    }
    function nyalakanLagi() {
      if (!kamera.aliran) return;
      const v = $('#video'); v.srcObject = kamera.aliran; v.play(); kamera.video = v; kamera.jalan = true;
      $('#mati').hidden = true; $('#ket').hidden = false; $('#ket').textContent = 'Siswa mengangkat kartu, lalu tekan "Pindai soal ' + d.soal[K.no].no + '"'; putarKartu();
    }

    function ringkas() {
      const q = d.soal[K.no], j = K.jawab[q.id];
      const n = { A: 0, B: 0, C: 0, D: 0 };
      Object.keys(j).forEach(sid => { if (n[j[sid]] !== undefined) n[j[sid]]++; });
      $('#nAda').textContent = Object.keys(j).length;
      const huruf = q.tipe === 'BS' ? ['A', 'B'] : HURUF.slice(0, q.opsi.length);
      $('#hitung').style.gridTemplateColumns = `repeat(${huruf.length},1fr)`;
      $('#hitung').innerHTML = huruf.map(h => `<div class="${K.tampilKunci && q.kunci === h ? 'benar' : ''}"><b>${n[h]}</b><span>${q.tipe === 'BS' ? (h === 'A' ? 'Benar' : 'Salah') : h}</span></div>`).join('');
      document.querySelectorAll('[data-opsi]').forEach(x => x.classList.toggle('kunci', K.tampilKunci && x.dataset.opsi === q.kunci));
      $('#kisi').innerHTML = K.rombel.siswa.map(s => `<span class="${j[s.id] ? 'ada' : ''}" title="${esc(s.nama)}">${s.nomor}${j[s.id] && K.tampilKunci ? `<small>${j[s.id]}</small>` : ''}</span>`).join('');
      const belum = K.rombel.siswa.filter(s => !j[s.id]);
      $('#belum').innerHTML = belum.length ? 'Belum terbaca: ' + belum.map(s => esc(s.nomor + '. ' + s.nama)).join(', ') : '<b style="color:var(--hijau)">Semua siswa sudah terbaca.</b>';
    }

    const kanvas = document.createElement('canvas'), cx = kanvas.getContext('2d', { willReadFrequently: true });
    let putaran = 0;
    function putarKartu(id) {
      if (id === undefined) id = ++putaran;
      if (id !== putaran || !kamera.jalan || !$('#lapis')) return;
      const v = kamera.video;
      if (v.readyState >= 2) {
        const w = Math.min(v.videoWidth, 1280), h = Math.round(v.videoHeight * w / v.videoWidth);
        kanvas.width = w; kanvas.height = h; cx.drawImage(v, 0, 0, w, h);
        let penanda = [];
        if (K.pindai) { try { penanda = K.detektor.detect(cx.getImageData(0, 0, w, h)); } catch (e) { penanda = []; } }
        const q = d.soal[K.no], lapis = $('#lapis'), lc = lapis.getContext('2d');
        lapis.width = w; lapis.height = h; lc.clearRect(0, 0, w, h);
        let baru = false;
        penanda.forEach(m => {
          const s = K.perNomor[m.id];
          if (!s) return;
          let hrf = hurufDariSudut(m.corners);
          const sah = q.tipe === 'BS' ? (hrf === 'A' || hrf === 'B') : HURUF.indexOf(hrf) < q.opsi.length;
          const c = K.calon[s.id];
          if (sah) {
            if (c && c.h === hrf) c.n++; else K.calon[s.id] = { h: hrf, n: 1 };
            if (K.calon[s.id].n >= 2 && K.jawab[q.id][s.id] !== hrf) { K.jawab[q.id][s.id] = hrf; K.ubah = true; baru = true; }
          }
          const ada = K.jawab[q.id][s.id];
          lc.lineWidth = Math.max(3, w / 300); lc.strokeStyle = ada ? '#2FD07F' : '#F2B233';
          lc.beginPath(); m.corners.forEach((p, i) => i ? lc.lineTo(p.x, p.y) : lc.moveTo(p.x, p.y)); lc.closePath(); lc.stroke();
          const x = Math.min.apply(null, m.corners.map(p => p.x)), y = Math.min.apply(null, m.corners.map(p => p.y));
          lc.font = `700 ${Math.max(16, w / 50)}px Plus Jakarta Sans, sans-serif`;
          const label = s.nomor + (ada && K.tampilKunci ? ' · ' + ada : '');
          const tw = lc.measureText(label).width + 12;
          lc.fillStyle = ada ? '#1E4636' : '#8A5E0C'; lc.fillRect(x, y - Math.max(22, w / 40), tw, Math.max(22, w / 40));
          lc.fillStyle = '#fff'; lc.fillText(label, x + 6, y - 6);
        });
        if (baru) { bunyi(true); ringkas(); }
      }
      setTimeout(() => requestAnimationFrame(() => putarKartu(id)), 90);
    }

    async function simpan() {
      if (!K.ubah) return true;
      const jawaban = {};
      d.soal.forEach(q => Object.keys(K.jawab[q.id]).forEach(sid => { (jawaban[sid] = jawaban[sid] || {})[q.id] = K.jawab[q.id][sid]; }));
      const tb = $('#tbLanjut'); if (tb) { tb.disabled = true; tb.textContent = 'Menyimpan…'; }
      try { const r = await panggil('tes.isiJawaban', { tesId: d.tes.id, rombelId: K.rombel.id, jawaban: jawaban, sumber: 'KARTU' }); K.ubah = false; toast(r.pesan); return true; }
      catch (e) { toast('Belum tersimpan: ' + e.message); if (tb) { tb.disabled = false; tb.textContent = 'Coba simpan lagi'; } return false; }
    }

    function layarSelesai() {
      const benar = {};
      K.rombel.siswa.forEach(s => { benar[s.id] = 0; });
      d.soal.forEach(q => Object.keys(K.jawab[q.id]).forEach(sid => { if (K.jawab[q.id][sid] === q.kunci) benar[sid]++; }));
      $('#isi').innerHTML = `<div class="papan"><h1>Tes selesai</h1><p class="redup">Jawaban kelas ${esc(K.rombel.nama)} sudah tersimpan di aplikasi. Lanjutkan di menu Tes dan asesmen → Koreksi untuk melihat nilai dan mengirimnya ke lembar penilaian.</p></div>
        <div class="papan"><h2>Ringkasan</h2><div class="daftar">${K.rombel.siswa.map(s => `<div class="item"><div class="isi"><b>${s.nomor}. ${esc(s.nama)}</b></div><span>${benar[s.id]} / ${d.soal.length} benar</span></div>`).join('')}</div></div>`;
      bawah(`<button class="tombol kedua" id="tbUlang">Ulangi dari soal 1</button>${d.rombel.length > 1 ? '<button class="tombol" id="tbKelasLain">Kelas lain</button>' : ''}`);
      $('#tbUlang').onclick = () => { K.no = 0; layarSoal(); };
      if ($('#tbKelasLain')) $('#tbKelasLain').onclick = () => layarPilihKelas();
    }
    window.addEventListener('beforeunload', e => { if (K.ubah) { e.preventDefault(); e.returnValue = ''; } });
    if (d.rombel.length === 1) pilihRombel(d.rombel[0].id); else layarPilihKelas();
  }

  mulai();
})();
