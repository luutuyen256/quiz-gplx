// Cụm nguyên văn theo nhóm. Không suy đáp án từ vị trí lựa chọn hoặc từ đơn lẻ.
const questionFocus = (() => {
  const prompts = {
    N001: /hạng (?:A1?|BE?|C[1E]?|D[12E]?)|(?:không )?được(?: phép)? điều khiển/giu,
    N002: /xe (?:gắn máy|ô tô con|ô tô|tải|mô tô)|(?:không )?được phép đi/giu,
    N003: /xe mô tô tay ga|lên dốc cao|xuống (?:đường )?dốc dài|qua đường sắt|số tự động/giu,
    N004: /cấm xe (?:ô tô )?(?:tải(?: vượt)?|rẽ trái)/giu,
    N005: /đường hai chiều|một làn xe cơ giới|\d+ km\/h/giu,
    N006: /(?:trên \d+ km\/h đến )?\d+ km\/h/giu,
    N007: /Ắc quy|Máy phát điện|Dây đai an toàn|Túi khí/giu,
    N008: /Người lái xe|Dừng xe|Đỗ xe/giu,
    N009: /không được thực hiện/giu,
    N010: /đường đôi|từ hai làn xe cơ giới trở lên|\d+ km\/h/giu,
    N011: /xe ô tô tự đổ|tăng số|giảm số/giu,
    N012: /Hết đoạn đường|xe thô sơ|xe ô tô/giu,
    N013: /ý nghĩa/giu,
    N014: /Lề đường|Dốc xuống|Dốc lên/giu,
    N015: /xe cơ giới|xe thô sơ/giu,
    N016: /bị nghiêm cấm/giu,
    N017: /chất ma túy|nồng độ cồn/giu,
    N018: /bị (?:nghiêm )?cấm/giu,
    N019: /Nơi nào|Biển nào|cấm quay đầu xe/giu,
    N020: /không được dừng xe, đỗ xe/giu,
    N021: /(?:không )?đủ điều kiện an toàn/giu,
    N022: /(?:không )?có báo hiệu đi theo vòng xuyến/giu,
    N023: /(?:không|đang) phát tín hiệu ưu tiên/giu,
    N024: /trên \d+ chỗ|đến 29 chỗ|hạng D2?|giường nằm/giu,
    N025: /Người (?:tập )?lái xe/giu,
    N026: /trong khu vực đông dân cư|đường hai chiều|đường đôi|một làn xe cơ giới|từ hai làn cơ giới trở lên|\d+ km\/h/giu,
    N027: /lái xe liên tục|làm việc|trong một ngày/giu,
    N028: /Người lái xe(?: mô tô)?/giu,
    N029: /rẽ phải|rẽ trái/giu,
    N030: /nhập vào|ra khỏi/giu,
    N031: /Ống xả|Dây đai an toàn/giu,
    N032: /ly hợp \(côn\)|hộp số/giu,
    N033: /hệ thống (?:lái|phanh)/giu,
    N034: /rẽ phải|rẽ trái/giu,
    N035: /ngày chẵn|ngày lẻ/giu,
    N036: /(?:không )?được đi vào/giu,
    N037: /(?:không )?có rào chắn/giu,
    N038: /kết thúc đường (?:đôi|cao tốc)/giu,
    N039: /bên (?:trái|phải)/giu,
    N040: /xử lý|đỗ xe/giu,
    N041: /Hết tốc độ tối (?:đa|thiểu)/giu,
    N042: /cầu vượt|hầm chui/giu,
    N043: /bên (?:trái|phải)/giu,
    N044: /hướng mũi tên|chấp hành đúng/giu,
    N045: /được quyền đi trước/giu,
    N046: /tín hiệu đèn|phải dừng lại|đi là đúng/giu,
    N047: /(?:xe|ô tô) tải|được phép đi/giu,
    N048: /chấp hành(?: đúng)?/giu
  };
  const vehicle = /(?:đến|trên) 28 chỗ|(?:không lớn hơn|trên) 3,5 tấn|^Xe buýt|xe mô tô|^Ô tô kéo rơ moóc|ô tô xi téc/giu;
  const answers = {
    S016: /đứng, nằm trên xe|kéo, đẩy xe khác/giu,
    N001: /ba bánh|trên 3.500 kg đến 7.500 kg|trên 08 chỗ|đến 16 chỗ|(?:đến|trên) 750 kg|sơ mi rơ moóc|nối toa/giu,
    N003: /phanh trước và phanh sau|về số thấp(?: từ chân dốc)?|nhả bàn đạp ga|phanh chân/giu,
    N005: vehicle, N010: vehicle, N026: /Ô tô tải|trên 28 chỗ/giu,
    N006: /\d+ m/giu,
    N007: /tích trữ điện năng|phát điện năng|nạp điện cho ắc quy|Giữ chặt người lái và hành khách/giu,
    N008: /xe cơ giới|đứng yên tạm thời|không được tắt máy|không giới hạn thời gian/giu,
    N009: /dàn hàng ngang|phần đường dành cho người đi bộ/giu,
    N011: /từ thấp đến cao|từ cao xuống thấp|vù ga/giu,
    N013: /(?:không )?vuông góc|đất đá|sụt lở/giu,
    N015: /xe gắn máy|xe đạp điện|xe vật nuôi kéo/giu,
    N016: /vật sắc nhọn|chất gây trơn trượt/giu,
    N018: /Lạng lách, đánh võng|rú ga liên tục|Dùng tay cầm và sử dụng điện thoại/giu,
    N020: /Song song cùng chiều|tầm nhìn bị che khuất|bên trái đường một chiều/giu,
    N021: /Giảm tốc độ|tín hiệu rẽ (?:phải|trái)|chưa được vượt/giu,
    N022: /bên trái|bên phải/giu,
    N023: /Không được vượt|Được vượt khi bảo đảm an toàn/giu,
    N024: /\d+ tuổi/giu,
    N025: /xe tập lái|giáo viên dạy lái|đủ tuổi, sức khỏe|đang còn điểm, còn hiệu lực/giu,
    N027: /Không quá \d+ giờ/giu,
    N028: /nhường đường cho người đi bộ|đội mũ bảo hiểm|cài quai đúng quy cách/giu,
    N029: /tín hiệu rẽ (?:trái|phải)|đổi sang làn đường bên trái/giu,
    N030: /nhường đường|làn đường tăng tốc|chuyển dần sang làn bên phải|làn đường giảm tốc/giu,
    N031: /khóa cài|cơ cấu hãm/giu,
    N032: /truyền hoặc ngắt truyền động|thay đổi mô men|chuyển động lùi/giu,
    N033: /thay đổi hướng|giảm tốc độ|đứng yên trên dốc/giu,
    N040: /dừng lại nếu gặp gia súc|từ 1\/2 thân xe trở lên/giu
  };
  const notes = {
    S015: 'So tư thế tay và hướng đứng của người điều khiển giao thông.',
    S016: 'Đề giống hệt. So hành vi ở giữa mỗi phương án, không chỉ đọc đoạn đầu.',
    S017: 'Đề giống hệt. Đọc đủ ba trường hợp trong từng câu.',
    N006: 'Chú ý mốc “trên”: đúng 60 km/h khác với trên 60 km/h.',
    N013: 'Không thể phân biệt bằng chữ “hai” hay “các”. Hãy nhìn biểu tượng trên biển.',
    N035: 'Đếm vạch trắng: hai vạch ứng với ngày chẵn, một vạch ứng với ngày lẻ. Nhớ xét cả biển cấm đỗ mọi ngày.'
  };
  const compareOptions = new Set(['N009','N016','N018','N020']);
  function note(group, q) {
    if (notes[group]) return notes[group];
    if (compareOptions.has(group)) return 'Lời hỏi không đủ để chọn đáp án. So từng hành vi, không dựa vào “sau đây” hay “dưới đây”.';
    if (q.images?.length) {
      if (q.chapter === 'VI') return 'Đối chiếu hướng xe, tín hiệu và biển báo trên từng sa hình.';
      if (q.chapter === 'V') return 'So hình, màu và ký hiệu. Số thứ tự biển chỉ đúng với hình này.';
      return 'So biểu tượng hoặc thiết bị trong hình, không đoán theo lời hỏi.';
    }
    return '';
  }
  function mark(text, pattern, escape, answer = false) {
    if (!pattern) return escape(text);
    let out = '', end = 0;
    for (const m of text.matchAll(pattern)) {
      out += escape(text.slice(end, m.index)) + (answer ? '<mark class="answer-key">' : '<mark>') + escape(m[0]) + '</mark>';
      end = m.index + m[0].length;
    }
    return out + escape(text.slice(end));
  }
  return {
    note,
    prompt: (group, text, escape) => mark(text, prompts[group], escape),
    answer: (group, text, escape) => mark(text, answers[group], escape, true)
  };
})();
