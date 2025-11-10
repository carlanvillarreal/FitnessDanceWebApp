var mysql = require('mysql');
var conn = mysql.createConnection({
    //host: '127.0.0.1',
    socketPath: '/Applications/XAMPP/xamppfiles/var/mysql/mysql.sock',
    user: 'root',
    password: '',
    database: 'FitnesDance_db'
});

conn.connect(function(err) {
    if (err) throw err;
    console.log('Database connected via socket!');
});

module.exports =conn;