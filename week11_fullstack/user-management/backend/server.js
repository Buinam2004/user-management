require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");

const app = express();

//Middleware
app.use(cors());
app.use(express.json());

// 1. Kết nối MongoDB Atlas
mongoose
  .connect(process.env.MONGO_URI, {
    dbName: "it4409",
  })
  .then(() => {
    console.log("Connected to MongoDB Atlas");
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err.message);
  });

//2. Định nghĩa User Model (Mongoose Schema)
const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, "Tên không được để trống"],
    minlength: [2, "Tên phải có ít nhất 2 ký tự"],
    trim: true, // Tự động loại bỏ khoảng trắng
  },
  age: {
    type: Number,
    required: [true, "Tuổi không được để trống"],
    min: [0, "Tuổi phải >= 0"],
    validate: {
      validator: Number.isInteger,
      message: "Tuổi phải là số nguyên",
    },
  },
  email: {
    type: String,
    required: [true, "Email không được để trống"],
    match: [/^\S+@\S+\.\S+$/, "Email không hợp lệ"],
    unique: true,
    lowercase: true,
    trim: true,
  },
  address: {
    type: String,
    trim: true,
  },
});

const User = mongoose.model("User", UserSchema);

//GET
app.get("/api/users", async (req, res) => {
  try {
    // Giới hạn và chuẩn hóa page/limit
    let page = parseInt(req.query.page) || 1;
    let limit = parseInt(req.query.limit) || 5;
    const search = req.query.search?.trim() || "";

    // Validate page >= 1
    if (page < 1) page = 1;

    // Giới hạn limit: min = 1, max = 100
    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;

    const filter = search
      ? {
          $or: [
            { name: { $regex: search, $options: "i" } },
            { email: { $regex: search, $options: "i" } },
            { address: { $regex: search, $options: "i" } },
          ],
        }
      : {};

    const skip = (page - 1) * limit;

    // Sử dụng Promise.all để truy vấn song song
    const [users, total] = await Promise.all([
      User.find(filter).skip(skip).limit(limit).lean(), // .lean() để tăng performance
      User.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limit);

    // Đảm bảo page không vượt quá totalPages
    if (page > totalPages && totalPages > 0) {
      page = totalPages;
    }

    res.json({
      page,
      limit,
      total,
      totalPages: totalPages || 1,
      data: users,
    });
  } catch (err) {
    console.error("GET /api/users error:", err);
    res.status(500).json({ error: "Lỗi server: " + err.message });
  }
});

//POST
app.post("/api/users", async (req, res) => {
  try {
    const { name, age, email, address } = req.body;

    // Chuẩn hóa dữ liệu đầu vào
    const userData = {
      name: name?.trim(),
      age: parseInt(age), // Chuyển sang số nguyên
      email: email?.trim().toLowerCase(),
    };

    // Chỉ thêm address nếu có giá trị
    if (address && address.trim()) {
      userData.address = address.trim();
    }

    // Kiểm tra email đã tồn tại chưa
    const existingUser = await User.findOne({ email: userData.email });
    if (existingUser) {
      return res.status(400).json({ error: "Email đã tồn tại trong hệ thống" });
    }

    const newUser = await User.create(userData);

    res.status(201).json({
      message: "Tạo người dùng thành công",
      data: newUser,
    });
  } catch (err) {
    console.error("POST /api/users error:", err);

    // Xử lý lỗi duplicate key (email trùng)
    if (err.code === 11000) {
      return res.status(400).json({ error: "Email đã tồn tại trong hệ thống" });
    }

    // Xử lý lỗi validation từ Mongoose
    if (err.name === "ValidationError") {
      const messages = Object.values(err.errors).map((e) => e.message);
      return res.status(400).json({ error: messages.join(", ") });
    }

    res.status(400).json({ error: err.message });
  }
});

//PUT
app.put("/api/users/:id", async (req, res) => {
  try {
    const { id } = req.params;

    // Kiểm tra ID hợp lệ
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "ID không hợp lệ" });
    }

    const { name, age, email, address } = req.body;

    // Chỉ cập nhật các trường được truyền vào
    const updateData = {};

    if (name !== undefined && name !== null) {
      updateData.name = name.trim();
    }

    if (age !== undefined && age !== null) {
      updateData.age = parseInt(age);
    }

    if (email !== undefined && email !== null) {
      const normalizedEmail = email.trim().toLowerCase();

      // Kiểm tra email mới có trùng với user khác không
      const existingUser = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: id }, // Loại user đang cập nhật
      });

      if (existingUser) {
        return res
          .status(400)
          .json({ error: "Email đã được sử dụng bởi người dùng khác" });
      }

      updateData.email = normalizedEmail;
    }

    // Chỉ cập nhật address nếu có giá trị
    if (address !== undefined) {
      updateData.address = address ? address.trim() : "";
    }

    // Kiểm tra có dữ liệu để cập nhật không
    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ error: "Không có dữ liệu để cập nhật" });
    }

    const updatedUser = await User.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
      context: "query",
    });

    if (!updatedUser) {
      return res.status(404).json({ error: "Không tìm thấy người dùng" });
    }

    res.json({
      message: "Cập nhật người dùng thành công",
      data: updatedUser,
    });
  } catch (err) {
    console.error("PUT /api/users/:id error:", err);

    // Xử lý lỗi duplicate key (email trùng)
    if (err.code === 11000) {
      return res
        .status(400)
        .json({ error: "Email đã được sử dụng bởi người dùng khác" });
    }

    // Xử lý lỗi validation
    if (err.name === "ValidationError") {
      const messages = Object.values(err.errors).map((e) => e.message);
      return res.status(400).json({ error: messages.join(", ") });
    }

    res.status(400).json({ error: err.message });
  }
});

//DELETE
app.delete("/api/users/:id", async (req, res) => {
  try {
    const { id } = req.params;

    // Kiểm tra ID hợp lệ trước khi xóa
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: "ID không hợp lệ" });
    }

    const deletedUser = await User.findByIdAndDelete(id);

    if (!deletedUser) {
      return res.status(404).json({ error: "Không tìm thấy người dùng" });
    }

    res.json({
      message: "Xóa người dùng thành công",
      data: deletedUser,
    });
  } catch (err) {
    console.error("DELETE /api/users/:id error:", err);
    res.status(400).json({ error: err.message });
  }
});

app.get("/", (req, res) => {
  res.json({ message: "User Management API is running" });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error("Global error handler:", err);
  res.status(500).json({ error: "Đã xảy ra lỗi không mong muốn" });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
