import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  query,
  orderBy,
  serverTimestamp
} from 'firebase/firestore';
import { db } from './firebase';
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
  Layers,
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

// Helper status Expired Date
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

  const [activeTab, setActiveTab] = useState('stok'); // 'stok' | 'pemakaian' | 'laporan'
  const [reportSubTab, setReportSubTab] = useState('pemakaian'); // 'pemakaian' | 'sisa'
  const [toast, setToast] = useState(null);

  // Filter Stok
  const [searchTerm, setSearchTerm] = useState('');
  const [quickFilter, setQuickFilter] = useState('Semua'); // Semua | Menipis | Habis | ED | Stok RS | Konsinyasi
  const [filterBidang, setFilterBidang] = useState('Semua');

  // Keranjang Pemakaian (Cart)
  const [cart, setCart] = useState([]); // [{ implantId, qty, noLot }]
  const [cartSearch, setCartSearch] = useState('');
  const [showCartDropdown, setShowCartDropdown] = useState(false);

  // Form Pasien
  const [usageForm, setUsageForm] = useState(() => ({
    tanggal: new Date().toISOString().split('T')[0],
    namaPasien: '',
    noRM: '',
    bidang: 'Ortopedi',
    tindakan: '',
    operator: '',
    perawatOK: localStorage.getItem('sim_implan_last_nurse') || ''
  }));

  // Filter Laporan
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

  // Modal Tambah/Edit Implan & Restock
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

  // Real-time Firestore Listeners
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

  const triggerLowStockAlert = (lowItems) => {
    if (lowItems.length === 0) return;
    const names = lowItems.map((i) => `${i.nama} (sisa ${i.stok})`).join(', ');
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('⚠️ Stok Implan Menipis!', {
        body: `Segera restock: ${names}`
      });
    }
  };

  // Computed Stats
  const lowStockImplants = useMemo(
    () => implants.filter((item) => item.stok <= item.minStok),
    [implants]
  );

  const nearEdImplants = useMemo(
    () =>
      implants.filter((item) => {
        const ed = getEdStatus(item.expiredDate);
        return ed.status === 'expired' || ed.status === 'near';
      }),
    [implants]
  );

  const uniqueVendors = useMemo(() => {
    const set = new Set(implants.map((i) => i.vendor).filter(Boolean));
    return Array.from(set).sort();
  }, [implants]);

  const filteredImplants = useMemo(() => {
    return implants.filter((item) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        (item.nama || '').toLowerCase().includes(q) ||
        (item.kode || '').toLowerCase().includes(q) ||
        (item.ukuran || '').toLowerCase().includes(q) ||
        (item.vendor || '').toLowerCase().includes(q);
      const matchBidang = filterBidang === 'Semua' || item.bidang === filterBidang;

      const ed = getEdStatus(item.expiredDate);
      const matchQuick =
        quickFilter === 'Semua' ||
        (quickFilter === 'Menipis' && item.stok > 0 && item.stok <= item.minStok) ||
        (quickFilter === 'Habis' && item.stok === 0) ||
        (quickFilter === 'ED' && (ed.status === 'expired' || ed.status === 'near')) ||
        (quickFilter === 'Stok RS' && item.kepemilikan === 'Stok RS') ||
        (quickFilter === 'Konsinyasi' && item.kepemilikan === 'Konsinyasi');

      return matchSearch && matchBidang && matchQuick;
    });
  }, [implants, searchTerm, filterBidang, quickFilter]);

  const cartAutocompleteOptions = useMemo(() => {
    const q = cartSearch.toLowerCase().trim();
    return implants
      .filter((imp) => imp.stok > 0)
      .filter(
        (imp) =>
          !q ||
          (imp.nama || '').toLowerCase().includes(q) ||
          (imp.ukuran || '').toLowerCase().includes(q) ||
          (imp.kode || '').toLowerCase().includes(q) ||
          (imp.bidang || '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [implants, cartSearch]);

  const filteredUsages = useMemo(() => {
    return usages
      .filter((u) => {
        const inDate = u.tanggal >= repStartDate && u.tanggal <= repEndDate;
        const matchBidang = repBidang === 'Semua' || u.bidang === repBidang;
        const hasMatchingItem = (u.items || []).some((it) => {
          const matchKep = repKepemilikan === 'Semua' || it.kepemilikan === repKepemilikan;
          const matchVen = repVendor === 'Semua' || it.vendor === repVendor;
          return matchKep && matchVen;
        });
        return inDate && matchBidang && hasMatchingItem;
      })
      .map((u) => ({
        ...u,
        items: (u.items || []).filter((it) => {
          const matchKep = repKepemilikan === 'Semua' || it.kepemilikan === repKepemilikan;
          const matchVen = repVendor === 'Semua' || it.vendor === repVendor;
          return matchKep && matchVen;
        })
      }));
  }, [usages, repStartDate, repEndDate, repBidang, repKepemilikan, repVendor]);

  const filteredStockReport = useMemo(() => {
    return implants.filter((item) => {
      const matchBidang = repBidang === 'Semua' || item.bidang === repBidang;
      const matchKep = repKepemilikan === 'Semua' || item.kepemilikan === repKepemilikan;
      const matchVen = repVendor === 'Semua' || item.vendor === repVendor;
      return matchBidang && matchKep && matchVen;
    });
  }, [implants, repBidang, repKepemilikan, repVendor]);

  // Cart Handlers
  const addToCart = (imp) => {
    if (imp.stok <= 0) {
      showToast(`Stok ${imp.nama} sedang habis.`, 'warning');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.implantId === imp.id);
      if (existing) {
        if (existing.qty >= imp.stok) {
          showToast(`Maksimal stok tersedia (${imp.stok} ${imp.satuan}).`, 'warning');
          return prev;
        }
        return prev.map((c) => (c.implantId === imp.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { implantId: imp.id, qty: 1, noLot: '' }];
    });
    showToast(`${imp.nama} masuk ke keranjang pemakaian.`);
  };

  const updateCartQty = (implantId, delta) => {
    const imp = implants.find((i) => i.id === implantId);
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.implantId !== implantId) return c;
          const nextQty = c.qty + delta;
          if (imp && nextQty > imp.stok) {
            showToast(`Stok tersisa hanya ${imp.stok} ${imp.satuan}.`, 'warning');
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

  // Master Implan CRUD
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

  // Restock Handler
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
      showToast(`Stok ${restockModal.nama} bertambah +${added} ${restockModal.satuan}.`);
      setRestockModal(null);
      setRestockQty(1);
      setRestockLot('');
      setRestockEd('');
      setRestockNote('');
    } catch (err) {
      showToast('Gagal restock: ' + err.message, 'warning');
    }
  };

  // Submit Pemakaian dari Keranjang
  const handleUsageSubmit = async (e) => {
    e.preventDefault();
    if (cart.length === 0) {
      showToast('Keranjang masih kosong. Pilih minimal 1 implan.', 'warning');
      return;
    }

    for (const row of cart) {
      const target = implants.find((i) => i.id === row.implantId);
      if (!target || target.stok < row.qty) {
        showToast(`Stok "${target?.nama || 'Implan'}" tidak mencukupi!`, 'warning');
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

  // Salin Format WA
  const copyLowStockWA = () => {
    if (lowStockImplants.length === 0 && nearEdImplants.length === 0) return;
    let text = `*LAPORAN STOK IMPLAN OK*\nTanggal: ${new Date().toLocaleDateString('id-ID')}\n\n`;

    if (lowStockImplants.length > 0) {
      text += `*⚠️ STOK MENIPIS / HABIS:*\n`;
      const grouped = {};
      lowStockImplants.forEach((item) => {
        const key = `${item.kepemilikan} - ${item.vendor}`;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(item);
      });
      Object.entries(grouped).forEach(([group, items]) => {
        text += `_${group}_\n`;
        items.forEach((it, idx) => {
          text += `${idx + 1}. ${it.nama} (${it.ukuran}) [${it.kode || '-'}] - Sisa: *${it.stok} ${it.satuan}* (Min: ${it.minStok})\n`;
        });
        text += '\n';
      });
    }

    if (nearEdImplants.length > 0) {
      text += `*⏳ PERINGATAN EXPIRED DATE (ED):*\n`;
      nearEdImplants.forEach((it, idx) => {
        const ed = getEdStatus(it.expiredDate);
        text += `${idx + 1}. ${it.nama} (${it.ukuran}) - ED: *${it.expiredDate}* (${ed.label}) | ${it.vendor}\n`;
      });
      text += '\n';
    }

    text += 'Mohon tindak lanjut pengadaan / refill. Terima kasih.';
    navigator.clipboard.writeText(text);
    showToast('Daftar order & ED disalin! Tinggal tempel ke WhatsApp.');
  };

  // Export CSV
  const exportCSV = () => {
    let csvContent = 'data:text/csv;charset=utf-8,';
    if (reportSubTab === 'sisa') {
      csvContent += 'Kode,Nama Implan,Bidang,Kategori,Ukuran,Kepemilikan,Vendor,Stok,Min Stok,Satuan,Expired Date,Status\n';
      filteredStockReport.forEach((i) => {
        const status = i.stok === 0 ? 'HABIS' : i.stok <= i.minStok ? 'MENIPIS' : 'AMAN';
        csvContent += `"${i.kode || ''}","${i.nama}","${i.bidang}","${i.kategori || ''}","${i.ukuran || ''}","${i.kepemilikan}","${i.vendor}",${i.stok},${i.minStok},"${i.satuan}","${i.expiredDate || '-'}","${status}"\n`;
      });
    } else {
      csvContent += 'Tanggal,Pasien,No RM,Bidang,Tindakan,Operator,Perawat OK,Nama Implan,Ukuran,Kepemilikan,Vendor,Qty,No Lot\n';
      filteredUsages.forEach((u) => {
        u.items.forEach((it) => {
          csvContent += `"${u.tanggal}","${u.namaPasien}","${u.noRM}","${u.bidang}","${u.tindakan}","${u.operator}","${u.perawatOK}","${it.nama}","${it.ukuran}","${it.kepemilikan}","${it.vendor}",${it.qty},"${it.noLot}"\n`;
        });
      });
    }
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute(
      'download',
      reportSubTab === 'sisa'
        ? `Laporan_Sisa_Implan_${new Date().toISOString().split('T')[0]}.csv`
        : `Laporan_Pemakaian_Implan_${repStartDate}_sd_${repEndDate}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = (patientRecord = null) => {
    setSelectedPrintPatient(patientRecord);
    setTimeout(() => window.print(), 150);
  };

  const getStockBarPercent = (stok, minStok) => {
    const target = Math.max(minStok * 2, 4);
    return Math.min(100, Math.round((stok / target) * 100));
  };

  return (
    <div className="min-h-screen bg-slate-50/80 text-slate-800 pb-28 md:pb-10">
      <style>{`
        @media print {
          @page { size: A4; margin: 12mm; }
          body { background: white !important; -webkit-print-color-adjust: exact; }
          .no-print { display: none !important; }
          .print-only { display: block !important; }
        }
      `}</style>

      {/* Toast */}
      {toast && (
        <div
          className={`no-print fixed top-20 right-4 left-4 md:left-auto md:w-auto z-50 flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-lg text-sm font-medium border backdrop-blur-md ${
            toast.type === 'warning'
              ? 'bg-amber-50/95 text-amber-900 border-amber-200'
              : 'bg-teal-50/95 text-teal-900 border-teal-200'
          }`}
        >
          {toast.type === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header Glassmorphism */}
      <header className="no-print bg-white/80 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-gradient-to-br from-teal-600 to-teal-700 text-white p-2.5 rounded-xl shadow-sm">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-extrabold text-slate-900 tracking-tight text-base sm:text-lg leading-none">
                SIM-IMPLAN OK
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                Stok RS & Konsinyasi Terpadu
              </p>
            </div>
          </div>

          {/* Desktop Tabs */}
          <nav className="hidden md:flex items-center bg-slate-100/80 p-1 rounded-xl gap-1">
            {[
              { id: 'stok', label: 'Stok Implan', icon: Package },
              { id: 'pemakaian', label: 'Keranjang Pakai', icon: ShoppingCart, badge: totalCartQty },
              { id: 'laporan', label: 'Laporan & Cetak', icon: ClipboardList }
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSelectedPrintPatient(null);
                  }}
                  className={`relative flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition ${
                    active
                      ? 'bg-white text-teal-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                  {tab.badge > 0 && (
                    <span className="ml-0.5 bg-teal-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              onClick={requestBrowserNotif}
              title="Aktifkan Notifikasi"
              className="relative p-2.5 text-slate-600 hover:bg-slate-100 rounded-xl transition"
            >
              <Bell className="w-5 h-5" />
              {(lowStockImplants.length > 0 || nearEdImplants.length > 0) && (
                <span className="absolute top-2 right-2 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white" />
              )}
            </button>
            <button
              onClick={openAddImplant}
              className="flex items-center gap-1.5 bg-teal-600 hover:bg-teal-700 active:scale-[0.98] text-white text-sm font-semibold px-3.5 py-2.5 rounded-xl shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Implan Baru</span>
              <span className="sm:hidden">Baru</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="no-print max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400 gap-2">
            <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
            <p className="text-sm font-medium">Menghubungkan ke database...</p>
          </div>
        ) : (
          <>
            {/* Alert Banner */}
            {(lowStockImplants.length > 0 || nearEdImplants.length > 0) && (
              <div className="bg-gradient-to-r from-amber-50 to-orange-50/70 border border-amber-200/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                <div className="flex items-start gap-3">
                  <div className="bg-amber-100 text-amber-700 p-2 rounded-xl shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-amber-950">
                      Perlu Perhatian:{' '}
                      {lowStockImplants.length > 0 && `${lowStockImplants.length} Stok Menipis/Habis`}
                      {lowStockImplants.length > 0 && nearEdImplants.length > 0 && ' • '}
                      {nearEdImplants.length > 0 && `${nearEdImplants.length} Mendekati ED`}
                    </h2>
                    <p className="text-xs text-amber-800/90 mt-0.5">
                      Salin daftar otomatis untuk dikirim ke Logistik RS atau Sales Vendor via WhatsApp.
                    </p>
                  </div>
                </div>
                <button
                  onClick={copyLowStockWA}
                  className="flex items-center justify-center gap-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-sm transition shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin Order WA
                </button>
              </div>
            )}

            {/* ==================== TAB 1: STOK IMPLAN ==================== */}
            {activeTab === 'stok' && (
              <div className="space-y-5">
                {/* KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                  <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
                    <div className="bg-teal-50 text-teal-600 p-2.5 rounded-xl shrink-0">
                      <Package className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">Total Jenis</p>
                      <p className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums">{implants.length}</p>
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
                    <div className="bg-rose-50 text-rose-600 p-2.5 rounded-xl shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">Stok Kritis</p>
                      <p className="text-xl sm:text-2xl font-extrabold text-rose-600 tabular-nums">{lowStockImplants.length}</p>
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
                    <div className="bg-amber-50 text-amber-600 p-2.5 rounded-xl shrink-0">
                      <CalendarClock className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">Pantau ED</p>
                      <p className="text-xl sm:text-2xl font-extrabold text-amber-600 tabular-nums">{nearEdImplants.length}</p>
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3.5">
                    <div className="bg-indigo-50 text-indigo-600 p-2.5 rounded-xl shrink-0">
                      <Activity className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">Tindakan</p>
                      <p className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums">{usages.length}</p>
                    </div>
                  </div>
                </div>

                {/* Search & Quick Filter Pills */}
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Cari nama implan, ukuran, kode REF, atau vendor..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-10 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition"
                      />
                    </div>
                    <select
                      value={filterBidang}
                      onChange={(e) => setFilterBidang(e.target.value)}
                      className="text-sm font-medium bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                    >
                      <option value="Semua">Semua Bidang</option>
                      {BIDANG_LIST.map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
                  </div>

                  {/* Horizontal Scrollable Chips */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {[
                      { id: 'Semua', label: `Semua (${implants.length})` },
                      { id: 'Menipis', label: `Menipis (${implants.filter((i) => i.stok > 0 && i.stok <= i.minStok).length})` },
                      { id: 'Habis', label: `Habis (${implants.filter((i) => i.stok === 0).length})` },
                      { id: 'ED', label: `ED < 3 Bln (${nearEdImplants.length})` },
                      { id: 'Stok RS', label: `Stok RS (${implants.filter((i) => i.kepemilikan === 'Stok RS').length})` },
                      { id: 'Konsinyasi', label: `Konsinyasi (${implants.filter((i) => i.kepemilikan === 'Konsinyasi').length})` }
                    ].map((chip) => {
                      const active = quickFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          onClick={() => setQuickFilter(chip.id)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                            active
                              ? 'bg-teal-600 text-white shadow-sm'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* MOBILE VIEW: Card List */}
                <div className="grid grid-cols-1 gap-3 md:hidden">
                  {filteredImplants.length === 0 ? (
                    <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-slate-400 text-sm">
                      Belum ada data implan. Tekan tombol <b>+ Baru</b> di kanan atas.
                    </div>
                  ) : (
                    filteredImplants.map((item) => {
                      const isHabis = item.stok === 0;
                      const isMenipis = item.stok > 0 && item.stok <= item.minStok;
                      const ed = getEdStatus(item.expiredDate);
                      const inCart = cart.find((c) => c.implantId === item.id);
                      const pct = getStockBarPercent(item.stok, item.minStok);

                      const accentColor = isHabis || ed.status === 'expired'
                        ? 'border-l-rose-500'
                        : isMenipis || ed.status === 'near'
                        ? 'border-l-amber-500'
                        : 'border-l-teal-500';

                      return (
                        <div
                          key={item.id}
                          className={`bg-white rounded-2xl border border-slate-200/80 border-l-4 ${accentColor} p-4 shadow-sm space-y-3`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                  {item.bidang}
                                </span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                    item.kepemilikan === 'Stok RS'
                                      ? 'bg-sky-50 text-sky-700'
                                      : 'bg-violet-50 text-violet-700'
                                  }`}
                                >
                                  {item.kepemilikan}
                                </span>
                                {(ed.status === 'expired' || ed.status === 'near') && (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                      ed.status === 'expired'
                                        ? 'bg-rose-100 text-rose-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {ed.label}
                                  </span>
                                )}
                              </div>
                              <h3 className="font-bold text-slate-900 text-sm leading-snug">{item.nama}</h3>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {item.ukuran || '-'} • REF: <span className="font-mono">{item.kode || '-'}</span>
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                                <Building2 className="w-3 h-3" /> {item.vendor}
                                {item.expiredDate && ` • ED: ${item.expiredDate}`}
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="text-lg font-extrabold text-slate-900 tabular-nums leading-none">
                                {item.stok}
                                <span className="text-xs font-medium text-slate-400 ml-1">{item.satuan}</span>
                              </div>
                              <span className="text-[10px] text-slate-400 tabular-nums">Min: {item.minStok}</span>
                            </div>
                          </div>

                          {/* Mini Progress Bar */}
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isHabis ? 'bg-rose-500' : isMenipis ? 'bg-amber-500' : 'bg-teal-500'
                              }`}
                              style={{ width: `${Math.max(pct, isHabis ? 0 : 8)}%` }}
                            />
                          </div>

                          {/* Action Buttons */}
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              onClick={() => addToCart(item)}
                              disabled={isHabis}
                              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition ${
                                isHabis
                                  ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                  : inCart
                                  ? 'bg-teal-50 text-teal-700 border border-teal-300'
                                  : 'bg-teal-600 hover:bg-teal-700 text-white shadow-sm'
                              }`}
                            >
                              <Plus className="w-4 h-4" />
                              {inCart ? `Di Keranjang (${inCart.qty})` : 'Pakai'}
                            </button>
                            <button
                              onClick={() => setRestockModal(item)}
                              className="px-3 py-2.5 bg-emerald-50 text-emerald-700 rounded-xl text-xs font-bold flex items-center gap-1"
                            >
                              <ArrowUpCircle className="w-4 h-4" />
                              Restock
                            </button>
                            <button
                              onClick={() => openEditImplant(item)}
                              className="p-2.5 text-slate-500 bg-slate-100 rounded-xl"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteImplant(item.id)}
                              className="p-2.5 text-rose-500 bg-rose-50 rounded-xl"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* DESKTOP VIEW: Clean Table */}
                <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50/80 text-slate-500 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider">
                        <tr>
                          <th className="px-5 py-3.5">Implan & Kode</th>
                          <th className="px-4 py-3.5">Bidang / Ukuran</th>
                          <th className="px-4 py-3.5">Kepemilikan / Vendor</th>
                          <th className="px-4 py-3.5">Expired Date</th>
                          <th className="px-4 py-3.5 w-36">Sisa Stok</th>
                          <th className="px-5 py-3.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredImplants.length === 0 ? (
                          <tr>
                            <td colSpan="6" className="px-5 py-10 text-center text-slate-400">
                              Belum ada data implan yang sesuai filter.
                            </td>
                          </tr>
                        ) : (
                          filteredImplants.map((item) => {
                            const isHabis = item.stok === 0;
                            const isMenipis = item.stok > 0 && item.stok <= item.minStok;
                            const ed = getEdStatus(item.expiredDate);
                            const inCart = cart.find((c) => c.implantId === item.id);
                            const pct = getStockBarPercent(item.stok, item.minStok);

                            return (
                              <tr key={item.id} className="hover:bg-slate-50/70 transition">
                                <td className="px-5 py-3.5">
                                  <div className="font-bold text-slate-900">{item.nama}</div>
                                  <div className="text-xs text-slate-500 font-mono mt-0.5">
                                    REF: {item.kode || '-'} <span className="font-sans">• {item.kategori || '-'}</span>
                                  </div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <span className="inline-block text-[11px] font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                                    {item.bidang}
                                  </span>
                                  <div className="text-xs text-slate-600 mt-1">{item.ukuran || '-'}</div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <span
                                    className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                      item.kepemilikan === 'Stok RS'
                                        ? 'bg-sky-50 text-sky-700 border border-sky-200/70'
                                        : 'bg-violet-50 text-violet-700 border border-violet-200/70'
                                    }`}
                                  >
                                    {item.kepemilikan}
                                  </span>
                                  <div className="text-xs text-slate-500 mt-1">{item.vendor}</div>
                                </td>
                                <td className="px-4 py-3.5">
                                  {item.expiredDate ? (
                                    <div>
                                      <div className="text-xs font-semibold tabular-nums text-slate-700">
                                        {item.expiredDate}
                                      </div>
                                      {ed.status === 'expired' && (
                                        <span className="text-[10px] font-bold text-rose-600">Kedaluwarsa</span>
                                      )}
                                      {ed.status === 'near' && (
                                        <span className="text-[10px] font-bold text-amber-600">{ed.label}</span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400">-</span>
                                  )}
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="flex items-baseline justify-between mb-1">
                                    <span className="font-extrabold text-slate-900 tabular-nums">
                                      {item.stok} <span className="text-xs font-normal text-slate-500">{item.satuan}</span>
                                    </span>
                                    <span className="text-[10px] text-slate-400 tabular-nums">Min {item.minStok}</span>
                                  </div>
                                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        isHabis ? 'bg-rose-500' : isMenipis ? 'bg-amber-500' : 'bg-teal-500'
                                      }`}
                                      style={{ width: `${Math.max(pct, isHabis ? 0 : 10)}%` }}
                                    />
                                  </div>
                                </td>
                                <td className="px-5 py-3.5 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      onClick={() => addToCart(item)}
                                      disabled={isHabis}
                                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                                        isHabis
                                          ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                          : inCart
                                          ? 'bg-teal-50 text-teal-700 border border-teal-300'
                                          : 'bg-teal-600 hover:bg-teal-700 text-white'
                                      }`}
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      {inCart ? `(${inCart.qty})` : 'Pakai'}
                                    </button>
                                    <button
                                      onClick={() => setRestockModal(item)}
                                      title="Restock"
                                      className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg"
                                    >
                                      <ArrowUpCircle className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={() => openEditImplant(item)}
                                      title="Edit"
                                      className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
                                    >
                                      <Edit3 className="w-4 h-4" />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteImplant(item.id)}
                                      title="Hapus"
                                      className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 2: KERANJANG PEMAKAIAN ==================== */}
            {activeTab === 'pemakaian' && (
              <div className="max-w-4xl mx-auto space-y-5">
                {/* Tambah Implan via Autocomplete */}
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
                  <h2 className="text-base font-bold text-slate-900 mb-1">1. Daftar Implan Dipakai</h2>
                  <p className="text-xs text-slate-500 mb-4">
                    Ketik nama/ukuran implan di bawah atau pilih langsung dari tab Stok Implan.
                  </p>

                  <div className="relative mb-4">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Ketik untuk tambah implan (misal: 3.5, Mesh, IOL)..."
                      value={cartSearch}
                      onFocus={() => setShowCartDropdown(true)}
                      onChange={(e) => {
                        setCartSearch(e.target.value);
                        setShowCartDropdown(true);
                      }}
                      className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                    />
                    {showCartDropdown && (
                      <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-20 max-h-64 overflow-y-auto divide-y divide-slate-100">
                        {cartAutocompleteOptions.length === 0 ? (
                          <div className="p-3 text-xs text-slate-400 text-center">Implan tidak ditemukan / stok habis.</div>
                        ) : (
                          cartAutocompleteOptions.map((imp) => (
                            <button
                              key={imp.id}
                              type="button"
                              onClick={() => {
                                addToCart(imp);
                                setCartSearch('');
                                setShowCartDropdown(false);
                              }}
                              className="w-full text-left px-4 py-2.5 hover:bg-teal-50 flex items-center justify-between gap-2 transition"
                            >
                              <div>
                                <div className="text-sm font-semibold text-slate-900">{imp.nama}</div>
                                <div className="text-xs text-slate-500">
                                  {imp.bidang} • {imp.ukuran || '-'} • {imp.kepemilikan}
                                </div>
                              </div>
                              <span className="text-xs font-bold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-lg shrink-0 tabular-nums">
                                Sisa {imp.stok}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {cart.length === 0 ? (
                    <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-6 text-center text-slate-400 text-sm">
                      Belum ada implan di keranjang. Gunakan pencarian di atas atau klik tombol <b>+ Pakai</b> di daftar stok.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {cart.map((row) => {
                        const imp = implants.find((i) => i.id === row.implantId);
                        if (!imp) return null;
                        return (
                          <div
                            key={row.implantId}
                            className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="flex-1">
                              <div className="font-bold text-slate-900 text-sm">{imp.nama}</div>
                              <div className="text-xs text-slate-500">
                                {imp.ukuran || '-'} • {imp.kepemilikan} ({imp.vendor}) • Sisa: {imp.stok}
                              </div>
                              <input
                                type="text"
                                placeholder="No. Lot / Batch (opsional)"
                                value={row.noLot}
                                onChange={(e) => updateCartLot(row.implantId, e.target.value)}
                                className="mt-2 w-full sm:w-56 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono"
                              />
                            </div>

                            {/* Stepper [-] [+] Besar */}
                            <div className="flex items-center justify-between sm:justify-end gap-3">
                              <div className="flex items-center bg-white border border-slate-200 rounded-xl p-1 gap-1 shadow-sm">
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(row.implantId, -1)}
                                  className="w-9 h-9 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 active:scale-95 transition"
                                >
                                  <Minus className="w-4 h-4" />
                                </button>
                                <span className="w-10 text-center font-extrabold text-slate-900 tabular-nums">
                                  {row.qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(row.implantId, 1)}
                                  className="w-9 h-9 flex items-center justify-center rounded-lg bg-teal-600 hover:bg-teal-700 text-white active:scale-95 transition"
                                >
                                  <Plus className="w-4 h-4" />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeFromCart(row.implantId)}
                                className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Form Data Pasien */}
                <form
                  onSubmit={handleUsageSubmit}
                  className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-4"
                >
                  <h2 className="text-base font-bold text-slate-900">2. Identitas Pasien & Tindakan</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal Operasi</label>
                      <input
                        type="date"
                        required
                        value={usageForm.tanggal}
                        onChange={(e) => setUsageForm({ ...usageForm, tanggal: e.target.value })}
                        className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Nama Pasien</label>
                      <input
                        type="text"
                        required
                        placeholder="Contoh: Ny. Siti Aminah"
                        value={usageForm.namaPasien}
                        onChange={(e) => setUsageForm({ ...usageForm, namaPasien: e.target.value })}
                        className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">No. Rekam Medis</label>
                      <input
                        type="text"
                        required
                        placeholder="Contoh: 14-22-09"
                        value={usageForm.noRM}
                        onChange={(e) => setUsageForm({ ...usageForm, noRM: e.target.value })}
                        className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Bidang / SMF</label>
                      <select
                        value={usageForm.bidang}
                        onChange={(e) => setUsageForm({ ...usageForm, bidang: e.target.value })}
                        className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white"
                      >
                        {BIDANG_LIST.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Nama Tindakan</label>
                      <input
                        type="text"
                        required
                        placeholder="Contoh: ORIF Tibia"
                        value={usageForm.tindakan}
                        onChange={(e) => setUsageForm({ ...usageForm, tindakan: e.target.value })}
                        className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Dokter Operator</label>
                      <input
                        type="text"
                        required
                        placeholder="Contoh: dr. Hendra, Sp.OT"
                        value={usageForm.operator}
                        onChange={(e) => setUsageForm({ ...usageForm, operator: e.target.value })}
                        className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Perawat Instrumen / Petugas OK
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Nama perawat (otomatis diingat)"
                        value={usageForm.perawatOK}
                        onChange={(e) => setUsageForm({ ...usageForm, perawatOK: e.target.value })}
                        className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={cart.length === 0}
                      className="w-full sm:w-auto bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white font-bold text-sm px-6 py-3 rounded-xl shadow-sm transition"
                    >
                      Simpan Pemakaian ({totalCartQty} item) & Potong Stok
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ==================== TAB 3: LAPORAN & CETAK ==================== */}
            {activeTab === 'laporan' && (
              <div className="space-y-4">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex bg-slate-100 p-1 rounded-xl gap-1">
                    <button
                      onClick={() => {
                        setReportSubTab('pemakaian');
                        setSelectedPrintPatient(null);
                      }}
                      className={`flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition ${
                        reportSubTab === 'pemakaian'
                          ? 'bg-white text-teal-700 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Laporan Pemakaian
                    </button>
                    <button
                      onClick={() => {
                        setReportSubTab('sisa');
                        setSelectedPrintPatient(null);
                      }}
                      className={`flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition ${
                        reportSubTab === 'sisa'
                          ? 'bg-white text-teal-700 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Laporan Sisa Stok
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={exportCSV}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs sm:text-sm font-bold px-3.5 py-2.5 rounded-xl transition"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Export Excel
                    </button>
                    <button
                      onClick={() => handlePrint(null)}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold px-4 py-2.5 rounded-xl transition"
                    >
                      <Printer className="w-4 h-4" />
                      Cetak PDF (A4)
                    </button>
                  </div>
                </div>

                {/* Filter Laporan */}
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {reportSubTab === 'pemakaian' && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Dari Tanggal</label>
                        <input
                          type="date"
                          value={repStartDate}
                          onChange={(e) => setRepStartDate(e.target.value)}
                          className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Sampai Tanggal</label>
                        <input
                          type="date"
                          value={repEndDate}
                          onChange={(e) => setRepEndDate(e.target.value)}
                          className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Bidang / SMF</label>
                    <select
                      value={repBidang}
                      onChange={(e) => setRepBidang(e.target.value)}
                      className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                    >
                      <option value="Semua">Semua Bidang</option>
                      {BIDANG_LIST.map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Kepemilikan</label>
                    <select
                      value={repKepemilikan}
                      onChange={(e) => setRepKepemilikan(e.target.value)}
                      className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                    >
                      <option value="Semua">Semua (Campuran)</option>
                      <option value="Stok RS">Stok RS</option>
                      <option value="Konsinyasi">Konsinyasi</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Vendor / Sumber</label>
                    <select
                      value={repVendor}
                      onChange={(e) => setRepVendor(e.target.value)}
                      className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2"
                    >
                      <option value="Semua">Semua Vendor</option>
                      {uniqueVendors.map((v) => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {reportSubTab === 'pemakaian' ? (
                  <div className="space-y-3">
                    {filteredUsages.length === 0 ? (
                      <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center text-slate-400 text-sm">
                        Belum ada data pemakaian pada filter ini.
                      </div>
                    ) : (
                      filteredUsages.map((u) => (
                        <div key={u.id} className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-slate-900">{u.namaPasien}</span>
                                <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-mono">
                                  RM: {u.noRM}
                                </span>
                                <span className="text-xs bg-teal-50 text-teal-700 px-2 py-0.5 rounded-md font-semibold">
                                  {u.bidang}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-1">
                                {u.tanggal} • {u.tindakan} • Operator: <b>{u.operator}</b> • Petugas: {u.perawatOK}
                              </p>
                            </div>
                            <button
                              onClick={() => handlePrint(u)}
                              className="inline-flex items-center gap-1.5 text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-2 rounded-xl self-start"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Cetak Lembar Pasien
                            </button>
                          </div>

                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead className="text-slate-500 bg-slate-50">
                                <tr>
                                  <th className="px-3 py-2">Nama Implan</th>
                                  <th className="px-3 py-2">Ukuran</th>
                                  <th className="px-3 py-2">Kepemilikan / Vendor</th>
                                  <th className="px-3 py-2">No. Lot</th>
                                  <th className="px-3 py-2 text-center">Qty</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {u.items.map((it, i) => (
                                  <tr key={i}>
                                    <td className="px-3 py-2 font-semibold text-slate-800">{it.nama}</td>
                                    <td className="px-3 py-2 text-slate-600">{it.ukuran}</td>
                                    <td className="px-3 py-2 text-slate-600">
                                      {it.kepemilikan} ({it.vendor})
                                    </td>
                                    <td className="px-3 py-2 font-mono text-slate-600">{it.noLot}</td>
                                    <td className="px-3 py-2 text-center font-bold tabular-nums">{it.qty}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] font-bold uppercase">
                          <tr>
                            <th className="px-4 py-3">Kode</th>
                            <th className="px-4 py-3">Nama Implan & Ukuran</th>
                            <th className="px-4 py-3">Bidang</th>
                            <th className="px-4 py-3">Kepemilikan / Vendor</th>
                            <th className="px-4 py-3">ED</th>
                            <th className="px-4 py-3 text-center">Sisa</th>
                            <th className="px-4 py-3 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredStockReport.map((item) => (
                            <tr key={item.id}>
                              <td className="px-4 py-2.5 font-mono text-xs">{item.kode || '-'}</td>
                              <td className="px-4 py-2.5">
                                <div className="font-semibold text-slate-900">{item.nama}</div>
                                <div className="text-xs text-slate-500">{item.ukuran || '-'}</div>
                              </td>
                              <td className="px-4 py-2.5 text-xs">{item.bidang}</td>
                              <td className="px-4 py-2.5 text-xs">{item.kepemilikan} - {item.vendor}</td>
                              <td className="px-4 py-2.5 text-xs tabular-nums">{item.expiredDate || '-'}</td>
                              <td className="px-4 py-2.5 text-center font-bold tabular-nums">
                                {item.stok} {item.satuan}
                              </td>
                              <td className="px-4 py-2.5 text-center text-xs font-bold">
                                {item.stok === 0 ? 'HABIS' : item.stok <= item.minStok ? 'MENIPIS' : 'AMAN'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* FLOATING CART BAR (Muncul saat ada item di keranjang & sedang di tab Stok) */}
      {activeTab === 'stok' && totalCartQty > 0 && (
        <div className="no-print fixed bottom-20 md:bottom-6 left-4 right-4 md:left-auto md:right-6 z-40">
          <button
            onClick={() => setActiveTab('pemakaian')}
            className="w-full md:w-auto flex items-center justify-between gap-4 bg-slate-900 hover:bg-slate-800 text-white px-5 py-3.5 rounded-2xl shadow-xl transition active:scale-[0.98]"
          >
            <div className="flex items-center gap-3">
              <div className="bg-teal-500 text-white w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold tabular-nums">
                {totalCartQty}
              </div>
              <div className="text-left">
                <p className="text-xs font-bold leading-tight">
                  {cart.length} Jenis Implan Dipilih
                </p>
                <p className="text-[11px] text-slate-300">Lanjut isi data pasien</p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-teal-400" />
          </button>
        </div>
      )}

      {/* MOBILE BOTTOM NAVIGATION (Glassmorphism) */}
      <nav className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/85 backdrop-blur-md border-t border-slate-200/80 px-2 py-1.5">
        <div className="grid grid-cols-3 gap-1">
          {[
            { id: 'stok', label: 'Stok', icon: Package },
            { id: 'pemakaian', label: 'Pakai', icon: ShoppingCart, badge: totalCartQty },
            { id: 'laporan', label: 'Laporan', icon: ClipboardList }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSelectedPrintPatient(null);
                }}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl transition ${
                  active ? 'text-teal-700 bg-teal-50/80' : 'text-slate-500'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {tab.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 bg-rose-500 text-white text-[10px] font-bold px-1.5 rounded-full tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-bold mt-0.5">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ==================== AREA CETAK A4 ==================== */}
      <div className="hidden print-only bg-white text-black p-2">
        <div className="border-b-2 border-black pb-3 mb-4 text-center">
          <h2 className="text-lg font-bold uppercase">INSTALASI BEDAH SENTRAL (IBS)</h2>
          <p className="text-sm font-semibold">
            {selectedPrintPatient
              ? 'LEMBAR PEMAKAIAN IMPLAN PASIEN'
              : reportSubTab === 'sisa'
              ? 'LAPORAN SISA STOK IMPLAN (STOCK OPNAME)'
              : 'REKAPITULASI PEMAKAIAN IMPLAN'}
          </p>
          <p className="text-xs text-slate-700 mt-0.5">
            {selectedPrintPatient
              ? `Tanggal Tindakan: ${selectedPrintPatient.tanggal}`
              : reportSubTab === 'sisa'
              ? `Per Tanggal: ${new Date().toLocaleDateString('id-ID')} | Bidang: ${repBidang} | Kepemilikan: ${repKepemilikan}`
              : `Periode: ${repStartDate} s/d ${repEndDate} | Bidang: ${repBidang} | Kepemilikan: ${repKepemilikan} | Vendor: ${repVendor}`}
          </p>
        </div>

        {selectedPrintPatient && (
          <div>
            <table className="w-full text-xs mb-4">
              <tbody>
                <tr>
                  <td className="py-1 w-32 font-semibold">Nama Pasien</td>
                  <td className="py-1">: {selectedPrintPatient.namaPasien}</td>
                  <td className="py-1 w-32 font-semibold">Dokter Operator</td>
                  <td className="py-1">: {selectedPrintPatient.operator}</td>
                </tr>
                <tr>
                  <td className="py-1 font-semibold">No. RM</td>
                  <td className="py-1">: {selectedPrintPatient.noRM}</td>
                  <td className="py-1 font-semibold">Bidang / SMF</td>
                  <td className="py-1">: {selectedPrintPatient.bidang}</td>
                </tr>
                <tr>
                  <td className="py-1 font-semibold">Tindakan</td>
                  <td className="py-1">: {selectedPrintPatient.tindakan}</td>
                  <td className="py-1 font-semibold">Perawat OK</td>
                  <td className="py-1">: {selectedPrintPatient.perawatOK}</td>
                </tr>
              </tbody>
            </table>

            <table className="w-full text-xs border-collapse border border-black mb-8">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-black px-2 py-1.5 text-center w-8">No</th>
                  <th className="border border-black px-2 py-1.5 text-left">Nama Implan & Kode</th>
                  <th className="border border-black px-2 py-1.5 text-left">Ukuran</th>
                  <th className="border border-black px-2 py-1.5 text-left">Kepemilikan / Vendor</th>
                  <th className="border border-black px-2 py-1.5 text-left">No. Lot / Batch</th>
                  <th className="border border-black px-2 py-1.5 text-center w-14">Qty</th>
                </tr>
              </thead>
              <tbody>
                {selectedPrintPatient.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="border border-black px-2 py-1.5 text-center">{idx + 1}</td>
                    <td className="border border-black px-2 py-1.5">{it.nama} ({it.kode})</td>
                    <td className="border border-black px-2 py-1.5">{it.ukuran}</td>
                    <td className="border border-black px-2 py-1.5">{it.kepemilikan} - {it.vendor}</td>
                    <td className="border border-black px-2 py-1.5">{it.noLot}</td>
                    <td className="border border-black px-2 py-1.5 text-center font-bold">{it.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-8 text-xs text-center mt-10">
              <div>
                <p>Dokter Operator,</p>
                <div className="h-16" />
                <p className="font-bold underline">{selectedPrintPatient.operator}</p>
              </div>
              <div>
                <p>Perawat Instrumen / Petugas OK,</p>
                <div className="h-16" />
                <p className="font-bold underline">{selectedPrintPatient.perawatOK}</p>
              </div>
            </div>
          </div>
        )}

        {!selectedPrintPatient && reportSubTab === 'pemakaian' && (
          <div>
            <table className="w-full text-[11px] border-collapse border border-black mb-8">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-black px-1.5 py-1.5">Tgl</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Pasien (RM)</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Operator / Tindakan</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Implan & Ukuran</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Vendor</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">No. Lot</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">Qty</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsages.flatMap((u) =>
                  u.items.map((it, idx) => (
                    <tr key={`${u.id}-${idx}`}>
                      <td className="border border-black px-1.5 py-1 text-center">{u.tanggal}</td>
                      <td className="border border-black px-1.5 py-1">{u.namaPasien} ({u.noRM})</td>
                      <td className="border border-black px-1.5 py-1">{u.operator} - {u.tindakan}</td>
                      <td className="border border-black px-1.5 py-1">{it.nama} ({it.ukuran})</td>
                      <td className="border border-black px-1.5 py-1">{it.kepemilikan} / {it.vendor}</td>
                      <td className="border border-black px-1.5 py-1">{it.noLot}</td>
                      <td className="border border-black px-1.5 py-1 text-center font-bold">{it.qty}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-8 text-xs text-center mt-8">
              <div>
                <p>Mengetahui, Kepala Ruang IBS</p>
                <div className="h-16" />
                <p>( ............................................ )</p>
              </div>
              <div>
                <p>Penanggung Jawab Logistik Implan</p>
                <div className="h-16" />
                <p>( ............................................ )</p>
              </div>
            </div>
          </div>
        )}

        {!selectedPrintPatient && reportSubTab === 'sisa' && (
          <div>
            <table className="w-full text-[11px] border-collapse border border-black mb-8">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-black px-1.5 py-1.5 w-8">No</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Kode</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Nama Implan & Ukuran</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Bidang</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Vendor</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">ED</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">Sisa</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredStockReport.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="border border-black px-1.5 py-1 text-center">{idx + 1}</td>
                    <td className="border border-black px-1.5 py-1">{item.kode || '-'}</td>
                    <td className="border border-black px-1.5 py-1">{item.nama} ({item.ukuran || '-'})</td>
                    <td className="border border-black px-1.5 py-1">{item.bidang}</td>
                    <td className="border border-black px-1.5 py-1">{item.kepemilikan} - {item.vendor}</td>
                    <td className="border border-black px-1.5 py-1 text-center">{item.expiredDate || '-'}</td>
                    <td className="border border-black px-1.5 py-1 text-center font-bold">{item.stok} {item.satuan}</td>
                    <td className="border border-black px-1.5 py-1 text-center">
                      {item.stok === 0 ? 'HABIS' : item.stok <= item.minStok ? 'MENIPIS' : 'AMAN'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-8 text-xs text-center mt-8">
              <div>
                <p>Mengetahui, Kepala Ruang IBS</p>
                <div className="h-16" />
                <p>( ............................................ )</p>
              </div>
              <div>
                <p>Petugas Stock Opname</p>
                <div className="h-16" />
                <p>( ............................................ )</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL TAMBAH / EDIT IMPLAN */}
      {showImplantModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <h3 className="font-bold text-slate-900">
                {editingImplant ? 'Edit Data Implan' : 'Tambah Master Implan Baru'}
              </h3>
              <button onClick={() => setShowImplantModal(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveImplant} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Implan</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: LCP 3.5mm / Hernia Mesh / IOL"
                  value={implantForm.nama}
                  onChange={(e) => setImplantForm({ ...implantForm, nama: e.target.value })}
                  className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bidang / SMF</label>
                  <select
                    value={implantForm.bidang}
                    onChange={(e) => setImplantForm({ ...implantForm, bidang: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                  >
                    {BIDANG_LIST.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
                  <input
                    type="text"
                    placeholder="Plate / Screw / Mesh / Stent"
                    value={implantForm.kategori}
                    onChange={(e) => setImplantForm({ ...implantForm, kategori: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kode REF / Katalog</label>
                  <input
                    type="text"
                    placeholder="Contoh: 223.561"
                    value={implantForm.kode}
                    onChange={(e) => setImplantForm({ ...implantForm, kode: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ukuran / Spesifikasi</label>
                  <input
                    type="text"
                    placeholder="Contoh: 3.5mm x 24mm"
                    value={implantForm.ukuran}
                    onChange={(e) => setImplantForm({ ...implantForm, ukuran: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kepemilikan</label>
                  <select
                    value={implantForm.kepemilikan}
                    onChange={(e) =>
                      setImplantForm({
                        ...implantForm,
                        kepemilikan: e.target.value,
                        vendor: e.target.value === 'Stok RS' ? 'Logistik RS' : ''
                      })
                    }
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                  >
                    <option value="Stok RS">Stok RS</option>
                    <option value="Konsinyasi">Konsinyasi</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Vendor / Sumber</label>
                  <input
                    type="text"
                    required
                    placeholder="Logistik RS / Nama Vendor"
                    value={implantForm.vendor}
                    onChange={(e) => setImplantForm({ ...implantForm, vendor: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Stok</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={implantForm.stok}
                    onChange={(e) => setImplantForm({ ...implantForm, stok: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Min. Stok</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={implantForm.minStok}
                    onChange={(e) => setImplantForm({ ...implantForm, minStok: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Satuan</label>
                  <input
                    type="text"
                    required
                    placeholder="pcs"
                    value={implantForm.satuan}
                    onChange={(e) => setImplantForm({ ...implantForm, satuan: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Expired Date</label>
                  <input
                    type="date"
                    value={implantForm.expiredDate}
                    onChange={(e) => setImplantForm({ ...implantForm, expiredDate: e.target.value })}
                    className="w-full text-sm border border-slate-200 rounded-xl px-2.5 py-2.5 bg-slate-50"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowImplantModal(false)}
                  className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-bold bg-teal-600 hover:bg-teal-700 text-white rounded-xl"
                >
                  Simpan Implan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL RESTOCK */}
      {restockModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <h3 className="font-bold text-slate-900">Restock Barang Masuk</h3>
              <button onClick={() => setRestockModal(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-xl mb-4 text-xs">
              <p className="font-bold text-slate-900 text-sm">{restockModal.nama}</p>
              <p className="text-slate-500 mt-0.5">
                {restockModal.ukuran || '-'} • {restockModal.kepemilikan} ({restockModal.vendor})
              </p>
              <p className="mt-1.5 text-slate-700">
                Stok saat ini: <b className="tabular-nums">{restockModal.stok} {restockModal.satuan}</b>
              </p>
            </div>

            <form onSubmit={handleRestockSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jumlah Masuk</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={restockQty}
                    onChange={(e) => setRestockQty(e.target.value)}
                    className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Update ED (Opsional)</label>
                  <input
                    type="date"
                    value={restockEd}
                    onChange={(e) => setRestockEd(e.target.value)}
                    className="w-full text-sm border border-slate-200 rounded-xl px-2.5 py-2.5 bg-slate-50"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">No. Lot / Batch</label>
                <input
                  type="text"
                  placeholder="Contoh: LOT-2026X"
                  value={restockLot}
                  onChange={(e) => setRestockLot(e.target.value)}
                  className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
                <input
                  type="text"
                  placeholder="Logistik RS / Refill Sales Vendor"
                  value={restockNote}
                  onChange={(e) => setRestockNote(e.target.value)}
                  className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRestockModal(null)}
                  className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl"
                >
                  Tambah Stok
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
