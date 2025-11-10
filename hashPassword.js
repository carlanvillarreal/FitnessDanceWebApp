const bcrypt = require('bcrypt');

(async () => {
    const password = '1234'; // La contraseña que quieras usar
    const hashedPassword = await bcrypt.hash(password, 10);
    console.log("Hashed password:", hashedPassword);
})();
//node hashPassword.js