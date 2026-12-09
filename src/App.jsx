import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  query,
  orderBy,
  serverTimestamp
} from 'firebase/firestore';
import { getToken } from 'firebase/messaging';
import { db, messaging } from './firebase';
import {
  Package,
  AlertTriangle,
  Plus,
  Minus,
  ShoppingCart,
  Printer,
  FileSpreadsheet,
  Search,
  CheckCircle2,
  Bell,
  Copy,
  Trash2,
  ArrowUpCircle,
  ClipboardList,
  X,
  Edit3,
  Loader2,
  CalendarClock,
  ArrowRight,
  Building2,
  Activity
} from 'lucide-react';

const BIDANG_LIST = [
  'Ortopedi',
  'Bedah Umum',
  'Mata (IOL)',
  'Urologi',
  'Bedah Saraf',
  'Obsgyn / THT',
  'Lainnya'
];

const getEdStatus = (edDate) => {
  if (!edDate) return { status: 'none', label: 'Tanpa ED', days: null };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(edDate);
  const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { status: 'expired', label: 'Kedaluwarsa', days: diffDays };
  if (diffDays <= 90) return { status: 'near', label: `ED ${diffDays} hr lagi`, days: diffDays };
  return { status: 'safe', label: edDate, days: diffDays };
};

export default function App() {
  const [implants, setImplants] = useState([]);
  const [usages, setUsages] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState('stok');
  const [reportSubTab, setReportSubTab] = useState('pemakaian');
  const [toast, setToast] = useState(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [quickFilter, setQuickFilter] = useState('Semua');
  const [filterBidang, setFilterBidang] = useState('Semua');

  const [cart, setCart] = useState([]);
  const [cartSearch, setCartSearch] = useState('');
  const [showCartDropdown, setShowCartDropdown] = useState(false);

  const [usageForm, setUsageForm] = useState(() => ({
    tanggal: new Date().toISOString().split('T')[0],
    namaPasien: '',
    noRM: '',
    bidang: 'Ortopedi',
    tindakan: '',
    operator: '',
    perawatOK: localStorage.getItem('sim_implan_last_nurse') || ''
  }));

  const [repStartDate, setRepStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });
  const [repEndDate, setRepEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [repBidang, setRepBidang] = useState('Semua');
  const [repKepemilikan, setRepKepemilikan] = useState('Semua');
  const [repVendor, setRepVendor] = useState('Semua');
  const [selectedPrintPatient, setSelectedPrintPatient] = useState(null);

  const [showImplantModal, setShowImplantModal] = useState(false);
  const [editingImplant, setEditingImplant] = useState(null);
  const [implantForm, setImplantForm] = useState({
    nama: '',
    kode: '',
    bidang: 'Ortopedi',
    kategori: '',
    ukuran: '',
    kepemilikan: 'Stok RS',
    vendor: 'Logistik RS',
    stok: 0,
    minStok: 2,
    satuan: 'pcs',
    expiredDate: ''
  });

  const [restockModal, setRestockModal] = useState(null);
  const [restockQty, setRestockQty] = useState(1);
  const [restockLot, setRestockLot] = useState('');
  const [restockEd, setRestockEd] = useState('');
  const [restockNote, setRestockNote] = useState('');

  useEffect(() => {
    const qImplants = query(collection(db, 'implants'), orderBy('nama', 'asc'));
    const unsubImplants = onSnapshot(
      qImplants,
      (snap) => {
        setImplants(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => {
        console.error(err);
        setLoading(false);
      }
    );

    const qUsages = query(collection(db, 'usages'), orderBy('createdAt', 'desc'));
    const unsubUsages = onSnapshot(qUsages, (snap) => {
      setUsages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubImplants();
      unsubUsages();
    };
  }, []);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3800);
  };

  const requestBrowserNotif = async () => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      showToast('Browser ini belum mendukung push notification.', 'warning');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast('Izin notifikasi ditolak.', 'warning');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      const token = await getToken(messaging, {
        vapidKey: 'BBdFj8B-bnsgOsXlCZyhT5AFarrTgyBGyHI2BEDbToQwU-Las039xtMRehOsqGb1zHeAzeshwBX6dP6xS1YuMmg',
        serviceWorkerRegistration: reg
      });
      if (token) {
        await setDoc(doc(db, 'fcm_tokens', token), {
          token,
          updatedAt: serverTimestamp()
        });
        showToast('Push notification aktif! HP ini akan menerima alert stok menipis.');
      }
    } catch (err) {
      console.error(err);
      showToast('Gagal mengaktifkan push notif: ' + err.message, 'warning');
    }
  };

  const triggerLowStockAlert = async (lowItems) => {
    if (lowItems.length === 0) return;
    const names = lowItems.map((i) => `${i.nama} (sisa${i.stok})`).join(', ');
    try {
      await fetch('/api/send-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '⚠️ Stok Implan Menipis!',
          body: `Segera restock: ${names}` }) }); } catch (err) { console.error('Gagal kirim push:', err); } };  const lowStockImplants = useMemo( () => implants.filter((item) => item.stok <= item.minStok), [implants] );  const nearEdImplants = useMemo( () => implants.filter((item) => { const ed = getEdStatus(item.expiredDate); return ed.status === 'expired' \vert{}\vert{} ed.status === 'near'; }), [implants] );  const uniqueVendors = useMemo(() => { const set = new Set(implants.map((i) => i.vendor).filter(Boolean)); return Array.from(set).sort(); }, [implants]);  const filteredImplants = useMemo(() => { return implants.filter((item) => { const q = searchTerm.toLowerCase(); const matchSearch = (item.nama \vert{}\vert{} '').toLowerCase().includes(q) \vert{}\vert{} (item.kode \vert{}\vert{} '').toLowerCase().includes(q) \vert{}\vert{} (item.ukuran \vert{}\vert{} '').toLowerCase().includes(q) \vert{}\vert{} (item.vendor \vert{}\vert{} '').toLowerCase().includes(q); const matchBidang = filterBidang === 'Semua' \vert{}\vert{} item.bidang === filterBidang;  const ed = getEdStatus(item.expiredDate); const matchQuick = quickFilter === 'Semua' \vert{}\vert{} (quickFilter === 'Menipis' && item.stok > 0 && item.stok <= item.minStok) \vert{}\vert{} (quickFilter === 'Habis' && item.stok === 0) \vert{}\vert{} (quickFilter === 'ED' && (ed.status === 'expired' \vert{}\vert{} ed.status === 'near')) \vert{}\vert{} (quickFilter === 'Stok RS' && item.kepemilikan === 'Stok RS') \vert{}\vert{} (quickFilter === 'Konsinyasi' && item.kepemilikan === 'Konsinyasi');  return matchSearch && matchBidang && matchQuick; }); }, [implants, searchTerm, filterBidang, quickFilter]);  const cartAutocompleteOptions = useMemo(() => { const q = cartSearch.toLowerCase().trim(); return implants .filter((imp) => imp.stok > 0) .filter( (imp) => !q \vert{}\vert{} (imp.nama \vert{}\vert{} '').toLowerCase().includes(q) \vert{}\vert{} (imp.ukuran \vert{}\vert{} '').toLowerCase().includes(q) \vert{}\vert{} (imp.kode \vert{}\vert{} '').toLowerCase().includes(q) \vert{}\vert{} (imp.bidang \vert{}\vert{} '').toLowerCase().includes(q) ) .slice(0, 8); }, [implants, cartSearch]);  const filteredUsages = useMemo(() => { return usages .filter((u) => { const inDate = u.tanggal >= repStartDate && u.tanggal <= repEndDate; const matchBidang = repBidang === 'Semua' \vert{}\vert{} u.bidang === repBidang; const hasMatchingItem = (u.items \vert{}\vert{} []).some((it) => { const matchKep = repKepemilikan === 'Semua' \vert{}\vert{} it.kepemilikan === repKepemilikan; const matchVen = repVendor === 'Semua' \vert{}\vert{} it.vendor === repVendor; return matchKep && matchVen; }); return inDate && matchBidang && hasMatchingItem; }) .map((u) => ({ ...u, items: (u.items \vert{}\vert{} []).filter((it) => { const matchKep = repKepemilikan === 'Semua' \vert{}\vert{} it.kepemilikan === repKepemilikan; const matchVen = repVendor === 'Semua' \vert{}\vert{} it.vendor === repVendor; return matchKep && matchVen; }) })); }, [usages, repStartDate, repEndDate, repBidang, repKepemilikan, repVendor]);  const filteredStockReport = useMemo(() => { return implants.filter((item) => { const matchBidang = repBidang === 'Semua' \vert{}\vert{} item.bidang === repBidang; const matchKep = repKepemilikan === 'Semua' \vert{}\vert{} item.kepemilikan === repKepemilikan; const matchVen = repVendor === 'Semua' \vert{}\vert{} item.vendor === repVendor; return matchBidang && matchKep && matchVen; }); }, [implants, repBidang, repKepemilikan, repVendor]);  const addToCart = (imp) => { if (imp.stok <= 0) { showToast(`Stok ${imp.nama} sedang habis.`, 'warning');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.implantId === imp.id);
      if (existing) {
        if (existing.qty >= imp.stok) {
          showToast(`Maksimal stok tersedia (${imp.stok} ${imp.satuan}).`, 'warning'); return prev; } return prev.map((c) => (c.implantId === imp.id ? { ...c, qty: c.qty + 1 } : c)); } return [...prev, { implantId: imp.id, qty: 1, noLot: '' }]; }); showToast(`${imp.nama} masuk ke keranjang pemakaian.`);
  };

  const updateCartQty = (implantId, delta) => {
    const imp = implants.find((i) => i.id === implantId);
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.implantId !== implantId) return c;
          const nextQty = c.qty + delta;
          if (imp && nextQty > imp.stok) {
            showToast(`Stok tersisa hanya ${imp.stok}${imp.satuan}.`, 'warning');
            return c;
          }
          return { ...c, qty: nextQty };
        })
        .filter((c) => c.qty > 0)
    );
  };

  const updateCartLot = (implantId, noLot) => {
    setCart((prev) => prev.map((c) => (c.implantId === implantId ? { ...c, noLot } : c)));
  };

  const removeFromCart = (implantId) => {
    setCart((prev) => prev.filter((c) => c.implantId !== implantId));
  };

  const totalCartQty = useMemo(() => cart.reduce((sum, c) => sum + c.qty, 0), [cart]);

  const openAddImplant = () => {
    setEditingImplant(null);
    setImplantForm({
      nama: '',
      kode: '',
      bidang: 'Ortopedi',
      kategori: '',
      ukuran: '',
      kepemilikan: 'Stok RS',
      vendor: 'Logistik RS',
      stok: 0,
      minStok: 2,
      satuan: 'pcs',
      expiredDate: ''
    });
    setShowImplantModal(true);
  };

  const openEditImplant = (item) => {
    setEditingImplant(item);
    setImplantForm({
      ...item,
      expiredDate: item.expiredDate || ''
    });
    setShowImplantModal(true);
  };

  const handleSaveImplant = async (e) => {
    e.preventDefault();
    if (!implantForm.nama.trim()) return;

    const cleanData = {
      nama: implantForm.nama.trim(),
      kode: (implantForm.kode || '').trim(),
      bidang: implantForm.bidang,
      kategori: (implantForm.kategori || '').trim(),
      ukuran: (implantForm.ukuran || '').trim(),
      kepemilikan: implantForm.kepemilikan,
      vendor:
        implantForm.kepemilikan === 'Stok RS' && !implantForm.vendor.trim()
          ? 'Logistik RS'
          : implantForm.vendor.trim(),
      stok: Number(implantForm.stok),
      minStok: Number(implantForm.minStok),
      satuan: (implantForm.satuan || 'pcs').trim(),
      expiredDate: implantForm.expiredDate || ''
    };

    try {
      if (editingImplant) {
        await updateDoc(doc(db, 'implants', editingImplant.id), cleanData);
        showToast('Data implan berhasil diperbarui.');
      } else {
        await addDoc(collection(db, 'implants'), {
          ...cleanData,
          createdAt: serverTimestamp()
        });
        showToast('Implan baru berhasil ditambahkan.');
      }
      setShowImplantModal(false);
    } catch (err) {
      showToast('Gagal menyimpan ke database: ' + err.message, 'warning');
    }
  };

  const handleDeleteImplant = async (id) => {
    if (window.confirm('Yakin ingin menghapus item implan ini dari daftar master?')) {
      try {
        await deleteDoc(doc(db, 'implants', id));
        showToast('Item implan dihapus.', 'warning');
      } catch (err) {
        showToast('Gagal menghapus: ' + err.message, 'warning');
      }
    }
  };

  const handleRestockSubmit = async (e) => {
    e.preventDefault();
    if (!restockModal || Number(restockQty) <= 0) return;

    const added = Number(restockQty);
    try {
      const batch = writeBatch(db);
      const impRef = doc(db, 'implants', restockModal.id);
      const updatePayload = { stok: restockModal.stok + added };
      if (restockEd) updatePayload.expiredDate = restockEd;
      batch.update(impRef, updatePayload);

      const restockRef = doc(collection(db, 'restocks'));
      batch.set(restockRef, {
        tanggal: new Date().toISOString().split('T')[0],
        implantId: restockModal.id,
        nama: restockModal.nama,
        qty: added,
        noLot: restockLot.trim(),
        expiredDate: restockEd || restockModal.expiredDate || '',
        note: restockNote.trim(),
        createdAt: serverTimestamp()
      });

      await batch.commit();
      showToast(`Stok ${restockModal.nama} bertambah +${added} ${restockModal.satuan}.`); setRestockModal(null); setRestockQty(1); setRestockLot(''); setRestockEd(''); setRestockNote(''); } catch (err) { showToast('Gagal restock: ' + err.message, 'warning'); } };  const handleUsageSubmit = async (e) => { e.preventDefault(); if (cart.length === 0) { showToast('Keranjang masih kosong. Pilih minimal 1 implan.', 'warning'); return; }  for (const row of cart) { const target = implants.find((i) => i.id === row.implantId); if (!target \vert{}\vert{} target.stok < row.qty) { showToast(`Stok "${target?.nama || 'Implan'}" tidak mencukupi!`, 'warning');
        return;
      }
    }

    const detailedItems = cart.map((row) => {
      const imp = implants.find((i) => i.id === row.implantId);
      return {
        implantId: imp.id,
        nama: imp.nama,
        kode: imp.kode || '-',
        ukuran: imp.ukuran || '-',
        kepemilikan: imp.kepemilikan,
        vendor: imp.vendor,
        qty: row.qty,
        noLot: row.noLot.trim() || '-'
      };
    });

    try {
      const batch = writeBatch(db);
      const newlyLowItems = [];

      detailedItems.forEach((d) => {
        const imp = implants.find((i) => i.id === d.implantId);
        const newStok = imp.stok - d.qty;
        batch.update(doc(db, 'implants', d.implantId), { stok: newStok });
        if (newStok <= imp.minStok) {
          newlyLowItems.push({ ...imp, stok: newStok });
        }
      });

      const usageRef = doc(collection(db, 'usages'));
      batch.set(usageRef, {
        ...usageForm,
        items: detailedItems,
        createdAt: serverTimestamp()
      });

      await batch.commit();
      if (usageForm.perawatOK.trim()) {
        localStorage.setItem('sim_implan_last_nurse', usageForm.perawatOK.trim());
      }
      triggerLowStockAlert(newlyLowItems);

      setCart([]);
      setUsageForm((prev) => ({
        ...prev,
        namaPasien: '',
        noRM: '',
        tindakan: '',
        operator: ''
      }));

      if (newlyLowItems.length > 0) {
        showToast(
          `Pemakaian disimpan! Perhatian: ${newlyLowItems.length} item implan kini menipis.`,
          'warning'
        );
      } else {
        showToast('Pemakaian implan tersimpan & stok otomatis terpotong.');
      }
      setActiveTab('laporan');
    } catch (err) {
      showToast('Gagal menyimpan pemakaian: ' + err.message, 'warning');
    }
  };

  const copyLowStockWA = () => {
    if (lowStockImplants.length === 0 && nearEdImplants.length === 0) return;
    let text = `*LAPORAN STOK IMPLAN OK*\nTanggal: ${new Date().toLocaleDateString('id-ID')}\n\n`;

    if (lowStockImplants.length > 0) {
      text += `*⚠️ STOK MENIPIS / HABIS:*\n`;
      const grouped = {};
      lowStockImplants.forEach((item) => {
        const key = `${item.kepemilikan} -${item.vendor}`;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(item);
      });
      Object.entries(grouped).forEach(([group, items]) => {
        text += `_${group}_\n`; items.forEach((it, idx) => { text += `${idx + 1}. ${it.nama} (${it.ukuran}) [${it.kode \vert{}\vert{} '-'}] - Sisa: *${it.stok} ${it.satuan}* (Min:${it.minStok})\n`;
        });
        text += '\n';
      });
    }

    if (nearEdImplants.length > 0) {
      text += `*⏳ PERINGATAN EXPIRED DATE (ED):*\n`;
      nearEdImplants.forEach((it, idx) => {
        const ed = getEdStatus(it.expiredDate);
        text += `${idx + 1}.${it.nama} (${it.ukuran}) - ED: *${it.expiredDate}* (${ed.label}) \vert{}${it.vendor}\n`;
      });
      text += '\n';
    }

    text += 'Mohon tindak lanjut pengadaan / refill. Terima kasih.';
    navigator.clipboard.writeText(text);
    showToast('Daftar order & ED disalin! Tinggal tempel ke WhatsApp.');
  };

  const exportCSV = () => {
    let csvContent = 'data:text/csv;charset=utf-8,';
    if (reportSubTab === 'sisa') {
      csvContent += 'Kode,Nama Implan,Bidang,Kategori,Ukuran,Kepemilikan,Vendor,Stok,Min Stok,Satuan,Expired Date,Status\n';
      filteredStockReport.forEach((i) => {
        const status = i.stok === 0 ? 'HABIS' : i.stok <= i.minStok ? 'MENIPIS' : 'AMAN';
        csvContent += `"${i.kode \vert{}\vert{} ''}","${i.nama}","${i.bidang}","${i.kategori || ''}","${i.ukuran \vert{}\vert{} ''}","${i.kepemilikan}","${i.vendor}",${i.stok},${i.minStok},"${i.satuan}","${i.expiredDate \vert{}\vert{} '-'}","${status}"\n`;
      });
    } else {
      csvContent += 'Tanggal,Pasien,No RM,Bidang,Tindakan,Operator,Perawat OK,Nama Implan,Ukuran,Kepemilikan,Vendor,Qty,No Lot\n';
      filteredUsages.forEach((u) => {
        u.items.forEach((it) => {
          csvContent += `"${u.tanggal}","${u.namaPasien}","${u.noRM}","${u.bidang}","${u.tindakan}","${u.operator}","${u.perawatOK}","${it.nama}","${it.ukuran}","${it.
