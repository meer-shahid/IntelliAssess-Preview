/**
 * IntelliAssess — Database Seed Script
 *
 * Seeds demo users (admin, teachers, students) and initial class data.
 * Run from the project root: node seed/seed.js
 *
 * NOTE: Requires MONGODB_URI in backend/.env
 */

require('dotenv').config({ path: './backend/.env' });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const path = require('path');

// Load seed data
const usersData = require('./data/users.json');
const classesData = require('./data/classes.json');

// ── Inline schema definitions (avoids importing from backend) ──

const userSchema = new mongoose.Schema(
  {
    name: String,
    email: { type: String, unique: true, lowercase: true },
    passwordHash: { type: String, select: false },
    role: { type: String, enum: ['admin', 'teacher', 'student'] },
    classIds: [mongoose.Schema.Types.ObjectId],
    subjectIds: [mongoose.Schema.Types.ObjectId],
    isActive: { type: Boolean, default: true },
    lastLogin: { type: Date, default: null },
  },
  { timestamps: true }
);

const classSchema = new mongoose.Schema(
  {
    name: String,
    grade: Number,
    description: String,
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const User = mongoose.models.User || mongoose.model('User', userSchema);
const Class = mongoose.models.Class || mongoose.model('Class', classSchema);

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('\n❌ MONGODB_URI is not set. Please create backend/.env from backend/.env.example\n');
    process.exit(1);
  }

  console.log('\n🌱 IntelliAssess Seed Script');
  console.log('=====================================');
  console.log(`📡 Connecting to MongoDB...`);

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log('✅ Connected\n');

  // ── Clear existing seed data (safe to re-run) ──
  await User.deleteMany({});
  await Class.deleteMany({});
  console.log('🗑️  Cleared existing data\n');

  // ── Seed users ──
  console.log('👤 Seeding users...');
  const SALT_ROUNDS = 12;
  const userDocs = [];

  for (const u of usersData) {
    const hash = await bcrypt.hash(u.password, SALT_ROUNDS);
    userDocs.push({
      name: u.name,
      email: u.email,
      passwordHash: hash,
      role: u.role,
      isActive: true,
    });
  }

  const insertedUsers = await User.insertMany(userDocs);
  console.log(`   ✅ ${insertedUsers.length} users seeded`);

  // Count by role
  const counts = insertedUsers.reduce((acc, u) => {
    acc[u.role] = (acc[u.role] || 0) + 1;
    return acc;
  }, {});
  Object.entries(counts).forEach(([role, count]) => {
    console.log(`      - ${role}: ${count}`);
  });

  // ── Seed classes ──
  console.log('\n🏫 Seeding classes...');
  const insertedClasses = await Class.insertMany(classesData);
  console.log(`   ✅ ${insertedClasses.length} classes seeded`);
  insertedClasses.forEach((c) => {
    console.log(`      - ${c.name} (Grade ${c.grade})`);
  });

  // ── Summary ──
  console.log('\n=====================================');
  console.log('✅ Seed complete!\n');
  console.log('📋 Demo Login Credentials:');
  console.log('   Admin    : admin@intelliassess.com    / Admin@123456');
  console.log('   Teacher  : teacher1@intelliassess.com / Teacher@123456');
  console.log('   Student  : student1@intelliassess.com / Student@123456');
  console.log('=====================================\n');

  await mongoose.connection.close();
  process.exit(0);
}

seed().catch((err) => {
  console.error('\n❌ Seed failed:', err.message);
  process.exit(1);
});
