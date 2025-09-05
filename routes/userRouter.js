import express from "express";
import {
  getUser,
  login,
  logout,
  register,
  updatePassword,
  updateProfile,
  forgotPassword,
  resetPassword,
} from "../controller/userController.js";
import { isAuthenticated } from "../middlewares/auth.js";

const router = express.Router();

router.get("/me",  getUser);
router.post("/register", register);
router.post("/login", login);
router.get("/logout", isAuthenticated, logout);

router.put("/password-update", isAuthenticated, updatePassword);
router.put("/me-profile-update", isAuthenticated, updateProfile);


// reset Password 
router.post("/password-forgot", forgotPassword);
router.put("/password-reset/:token", resetPassword);

export default router;
