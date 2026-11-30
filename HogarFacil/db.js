const { createHash, randomUUID } = require("node:crypto");

const demoHomes = [
  {
    id: "mision",
    title: "Casa con patio",
    zone: "Las Misiones",
    kind: "Casa",
    operation: "Venta",
    price: 2150000,
    rooms: 3,
    photo: "casa1",
  },
  {
    id: "alamos",
    title: "Casa de dos habitaciones",
    zone: "Álamos",
    kind: "Casa",
    operation: "Renta",
    price: 9800,
    rooms: 2,
    photo: "casa2",
  },
  {
    id: "centro",
    title: "Departamento luminoso",
    zone: "Centro",
    kind: "Departamento",
    operation: "Renta",
    price: 7500,
    rooms: 1,
    photo: "portada",
  },
];

const testMode = process.env.NODE_ENV === "test";
const memory = {
  users: new Map(),
  homes: new Map(),
  leads: new Map(),
  profilePhotos: new Map(),
};
let firestore;
let profilePhotoBucket;

function emailDocumentId(email) {
  return createHash("sha256").update(email).digest("hex");
}

async function init() {
  if (testMode) {
    if (memory.homes.size === 0) {
      for (const home of demoHomes)
        memory.homes.set(home.id, {
          ...home,
          owner: "piloto",
          available: true,
          visits: 0,
        });
    }
    return;
  }

  const { applicationDefault, cert, getApps, initializeApp } = require("firebase-admin/app");
  const { getFirestore } = require("firebase-admin/firestore");
  const accountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  let account;
  if (accountJson) {
    try {
      account = JSON.parse(accountJson);
    } catch (error) {
      throw Error("FIREBASE_SERVICE_ACCOUNT_JSON debe contener JSON válido", {
        cause: error,
      });
    }
  }
  const projectId = process.env.FIREBASE_PROJECT_ID || account?.project_id;
  if (!projectId)
    throw Error("Configura FIREBASE_PROJECT_ID para conectar con Firestore");

  const app =
    getApps()[0] ||
    initializeApp({
      projectId,
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined,
      credential: account ? cert(account) : applicationDefault(),
    });
  firestore = getFirestore(app);
  if (process.env.FIREBASE_STORAGE_BUCKET) {
    const { getStorage } = require("firebase-admin/storage");
    profilePhotoBucket = getStorage(app).bucket(
      process.env.FIREBASE_STORAGE_BUCKET,
    );
  }

  const existingHomes = await firestore.collection("homes").limit(1).get();
  if (existingHomes.empty) {
    const batch = firestore.batch();
    for (const home of demoHomes) {
      batch.set(firestore.collection("homes").doc(home.id), {
        ...home,
        owner: "piloto",
        available: true,
        visits: 0,
      });
    }
    await batch.commit();
  }
}

async function getUserById(id) {
  if (testMode) return memory.users.get(id) || null;
  const doc = await firestore.collection("users").doc(id).get();
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

async function updateUserProfile(id, values) {
  const updatedAt = Date.now();
  if (testMode) {
    const account = memory.users.get(id);
    if (!account) return null;
    Object.assign(account, values, { updatedAt });
    return { ...account };
  }
  const ref = firestore.collection("users").doc(id);
  const account = await ref.get();
  if (!account.exists) return null;
  await ref.update({ ...values, updatedAt });
  return getUserById(id);
}

function isProfilePhotoConfigured() {
  return testMode || Boolean(profilePhotoBucket);
}

async function saveProfilePhoto(id, contents, contentType) {
  const photoUpdatedAt = Date.now();
  if (testMode) {
    const account = memory.users.get(id);
    if (!account) return false;
    memory.profilePhotos.set(id, {
      contents: Buffer.from(contents),
      contentType,
    });
    account.photoContentType = contentType;
    account.photoUpdatedAt = photoUpdatedAt;
    return true;
  }
  if (!profilePhotoBucket) return false;
  await profilePhotoBucket.file("profile-photos/" + id).save(contents, {
    resumable: false,
    metadata: {
      contentType,
      cacheControl: "private, no-store",
    },
  });
  await firestore.collection("users").doc(id).update({
    photoContentType: contentType,
    photoUpdatedAt,
  });
  return true;
}

async function getProfilePhoto(id) {
  if (testMode) {
    const photo = memory.profilePhotos.get(id);
    return photo
      ? { contents: Buffer.from(photo.contents), contentType: photo.contentType }
      : null;
  }
  if (!profilePhotoBucket) return null;
  const account = await getUserById(id);
  if (!account?.photoContentType) return null;
  const [contents] = await profilePhotoBucket
    .file("profile-photos/" + id)
    .download();
  return { contents, contentType: account.photoContentType };
}

async function getUserByEmail(email) {
  if (testMode) {
    const id = emailDocumentId(email);
    return memory.users.get(id) || null;
  }
  const snapshot = await firestore
    .collection("users")
    .where("email", "==", email)
    .limit(1)
    .get();
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function createUser(user) {
  const id = emailDocumentId(user.email);
  if (testMode) {
    if (memory.users.has(id)) {
      const error = Error("Este correo ya tiene una cuenta");
      error.code = "EMAIL_EXISTS";
      throw error;
    }
    memory.users.set(id, { id, ...user });
    return id;
  }

  try {
    await firestore.collection("users").doc(id).create(user);
  } catch (error) {
    if (error.code === 6 || error.code === "already-exists") {
      const duplicate = Error("Este correo ya tiene una cuenta");
      duplicate.code = "EMAIL_EXISTS";
      throw duplicate;
    }
    throw error;
  }
  return id;
}

function publicHome(doc) {
  return { id: doc.id, ...doc.data() };
}

function catalogHome(home) {
  const { id, title, zone, kind, operation, price, rooms, photo } = home;
  return { id, title, zone, kind, operation, price, rooms, photo };
}

async function listHomes() {
  if (testMode)
    return [...memory.homes.values()]
      .filter((home) => home.available)
      .map(catalogHome)
      .sort((a, b) => a.title.localeCompare(b.title, "es"));

  const snapshot = await firestore
    .collection("homes")
    .where("available", "==", true)
    .get();
  return snapshot.docs
    .map(publicHome)
    .map(catalogHome)
    .sort((a, b) => a.title.localeCompare(b.title, "es"));
}

async function listAgencyHomes(owner) {
  if (testMode)
    return [...memory.homes.values()]
      .filter((home) => home.owner === owner)
      .map((home) => ({ ...home }));
  const snapshot = await firestore
    .collection("homes")
    .where("owner", "==", owner)
    .get();
  return snapshot.docs.map(publicHome);
}

async function getHome(id) {
  if (testMode) return memory.homes.get(id) || null;
  const doc = await firestore.collection("homes").doc(id).get();
  return doc.exists ? publicHome(doc) : null;
}

async function incrementHomeVisits(id) {
  if (testMode) {
    const home = memory.homes.get(id);
    if (home?.available) home.visits += 1;
    return;
  }
  const { FieldValue } = require("firebase-admin/firestore");
  await firestore
    .collection("homes")
    .doc(id)
    .update({ visits: FieldValue.increment(1) });
}

async function createLead(lead) {
  const id = randomUUID();
  if (testMode) {
    memory.leads.set(id, { id, ...lead });
    return id;
  }
  await firestore.collection("leads").doc(id).create(lead);
  return id;
}

async function listAgencyLeads(owner) {
  let leads;
  if (testMode) {
    leads = [...memory.leads.values()].filter((lead) => lead.owner === owner);
  } else {
    const snapshot = await firestore
      .collection("leads")
      .where("owner", "==", owner)
      .get();
    leads = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  }
  const homes = new Map(
    (await listAgencyHomes(owner)).map((home) => [home.id, home.title]),
  );
  return leads
    .map((lead) => ({
      id: lead.id,
      message: lead.message,
      state: lead.state,
      title: homes.get(lead.home) || "Anuncio retirado",
      email: lead.citizenEmail,
      createdAt: lead.createdAt,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function saveHome(home, owner) {
  const id = home.id || randomUUID();
  const values = {
    title: home.title,
    zone: home.zone,
    kind: home.kind,
    operation: home.operation,
    price: home.price,
    rooms: home.rooms,
    available: home.available,
  };
  if (testMode) {
    const current = memory.homes.get(id);
    if (home.id && (!current || current.owner !== owner)) return false;
    memory.homes.set(id, {
      ...(current || { id, owner, photo: "casa1", visits: 0 }),
      ...values,
    });
    return true;
  }

  const ref = firestore.collection("homes").doc(id);
  if (home.id) {
    const current = await ref.get();
    if (!current.exists || current.get("owner") !== owner) return false;
    await ref.update(values);
  } else {
    await ref.create({
      ...values,
      owner,
      photo: "casa1",
      visits: 0,
      createdAt: Date.now(),
    });
  }
  return true;
}

async function markLeadAttended(id, owner) {
  if (testMode) {
    const lead = memory.leads.get(id);
    if (!lead || lead.owner !== owner) return false;
    lead.state = "Atendido";
    return true;
  }
  const ref = firestore.collection("leads").doc(id);
  const lead = await ref.get();
  if (!lead.exists || lead.get("owner") !== owner) return false;
  await ref.update({ state: "Atendido" });
  return true;
}

module.exports = {
  init,
  getUserById,
  updateUserProfile,
  isProfilePhotoConfigured,
  saveProfilePhoto,
  getProfilePhoto,
  getUserByEmail,
  createUser,
  listHomes,
  listAgencyHomes,
  getHome,
  incrementHomeVisits,
  createLead,
  listAgencyLeads,
  saveHome,
  markLeadAttended,
};
