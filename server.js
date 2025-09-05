import app from "./app.js";
import cloudinary from "cloudinary";

cloudinary.v2.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

app.listen(process.env.PORT, "0.0.0.0", () => {
  console.log("**************Server is Runing*************");
  console.log(`***********PORT ==========> http://localhost:${process.env.PORT}`)
  console.log(`Server lisstening at port ${process.env.PORT}`);
  
});
