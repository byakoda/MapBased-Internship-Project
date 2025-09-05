using Microsoft.AspNetCore.Mvc;
using Basarsoft.Api.Infrastructure;
using Basarsoft.Api.Infrastructure.Repositories;
using Basarsoft.Api.Rules;
using Basarsoft.Api.Entity;
using System.Linq;

namespace Basarsoft.Api.Controllers;

[ApiController]
[Route("api/[controller]/[action]")]
public class RulesController : ControllerBase
{
    private readonly IUnitOfWork _uow;
    private readonly IGenericRepository<PlacementRule> _repo;
    private readonly IGenericRepository<CategoryCombinationRule> _comboRepo;

    public RulesController(IUnitOfWork uow)
    {
        _uow = uow;
        _repo = _uow.Repository<PlacementRule>();
        _comboRepo = _uow.Repository<CategoryCombinationRule>();
    }

    [HttpGet]
    public IActionResult GetAll()
    {
        var items = _repo.Query().ToList();
        return Ok(items);
    }

    public record UpsertRuleDto
    {
        public GeometryType TargetType { get; set; }
        public List<string>? Allowed { get; set; }
        public List<string>? Denied { get; set; }
    }

    [HttpPost]
    public IActionResult Upsert([FromBody] UpsertRuleDto dto)
    {
        if (!Enum.IsDefined(typeof(GeometryType), dto.TargetType))
            return BadRequest("Invalid target type");

        var existing = _repo.Query().FirstOrDefault(r => r.TargetType == dto.TargetType);
        if (existing == null)
        {
            existing = new PlacementRule { TargetType = dto.TargetType };
            existing.SetAllowed(dto.Allowed ?? new());
            existing.SetDenied(dto.Denied ?? new());
            _repo.Add(existing);
        }
        else
        {
            existing.SetAllowed(dto.Allowed ?? new());
            existing.SetDenied(dto.Denied ?? new());
            _repo.Update(existing);
        }

        _uow.SaveChanges();
        return Ok(existing);
    }

    // --- Yeni: Koddan görerek güncelleme örnekleri ---

    /// <summary>
    /// Varsayılan iki kuralı koddan seed eder. (LineString ve Polygon)
    /// Bu metodu çağırdığında hangi allowed/denied set edildiğini dosyada net görürsün.
    /// </summary>
    [HttpPost]
    public IActionResult SeedDefaults()
    {
        // LineString: sadece Stop/Station kabul; Anchor/Hazard yasak
        var line = _repo.Query().FirstOrDefault(r => r.TargetType == GeometryType.LineString)
                   ?? new PlacementRule { TargetType = GeometryType.LineString };
        line.SetAllowed(new[] { "Trafo", "Elektrik Direği" });
        line.SetDenied(new[]  { "Su Vanası", "Doğalgaz Vanası" });
        if (line.Id == 0) _repo.Add(line); else _repo.Update(line);

        // Polygon: sadece Building/Park kabul; Restricted/Water yasak
        var poly = _repo.Query().FirstOrDefault(r => r.TargetType == GeometryType.Polygon)
                   ?? new PlacementRule { TargetType = GeometryType.Polygon };
        poly.SetAllowed(new[] { "Havuz", "Park" });
        poly.SetDenied(new[]  { "Bina", "Okul" });
        if (poly.Id == 0) _repo.Add(poly); else _repo.Update(poly);

        _uow.SaveChanges();
        return Ok(new { message = "Seeded defaults for LineString and Polygon." });
    }

    /// <summary>
    /// Belirli bir hedef tip için kuralları temizler (allowed/denied null yapılır).
    /// </summary>
    [HttpPost]
    public IActionResult Clear([FromBody] GeometryType targetType)
    {
        var existing = _repo.Query().FirstOrDefault(r => r.TargetType == targetType);
        if (existing == null) return NotFound();
        existing.SetAllowed(Array.Empty<string>());
        existing.SetDenied(Array.Empty<string>());
        _repo.Update(existing);
        _uow.SaveChanges();
        return Ok(existing);
    }

    // --- Kategori Kombinasyonu Kuralları ---

    public record CategoryCombinationRuleDto
    {
        public string PointCategory { get; set; } = "";
        public string TargetCategory { get; set; } = "";
        public bool IsForbidden { get; set; }
    }

    /// <summary>
    /// Kategori kombinasyonu kurallarını listeler (DB'den).
    /// </summary>
    [HttpGet]
    public IActionResult GetCategoryCombinations()
    {
        var rules = _comboRepo.Query().ToList();
        return Ok(rules);
    }

    /// <summary>
    /// Kategori kombinasyonu kuralı ekler/günceller.
    /// </summary>
    [HttpPost]
    public IActionResult UpsertCategoryCombination([FromBody] CategoryCombinationRuleDto dto)
    {
        if (string.IsNullOrWhiteSpace(dto.PointCategory) || string.IsNullOrWhiteSpace(dto.TargetCategory))
            return BadRequest("PointCategory and TargetCategory are required.");

        var existing = _comboRepo.Query().FirstOrDefault(r => 
            r.PointCategory == dto.PointCategory && r.TargetCategory == dto.TargetCategory);

        if (existing == null)
        {
            existing = new CategoryCombinationRule
            {
                PointCategory = dto.PointCategory.Trim(),
                TargetCategory = dto.TargetCategory.Trim(),
                IsForbidden = dto.IsForbidden
            };
            _comboRepo.Add(existing);
        }
        else
        {
            existing.IsForbidden = dto.IsForbidden;
            _comboRepo.Update(existing);
        }

        _uow.SaveChanges();
        return Ok(existing);
    }

    /// <summary>
    /// Kategori kombinasyonu kuralını siler.
    /// </summary>
    [HttpDelete("{id:int}")]
    public IActionResult DeleteCategoryCombination(int id)
    {
        var existing = _comboRepo.GetById(id);
        if (existing == null) return NotFound();
        
        _comboRepo.Remove(existing);
        _uow.SaveChanges();
        return Ok(new { message = "Category combination rule deleted." });
    }

    /// <summary>
    /// Kategori kombinasyonu kuralını test eder (gerçek zamanlı kontrol).
    /// </summary>
    [HttpPost]
    public IActionResult TestCategoryCombination([FromBody] CategoryCombinationRuleDto dto)
    {
        var isForbidden = _comboRepo.Query().Any(r => 
            r.PointCategory == dto.PointCategory && 
            r.TargetCategory == dto.TargetCategory && 
            r.IsForbidden);
        
        return Ok(new { 
            PointCategory = dto.PointCategory,
            TargetCategory = dto.TargetCategory,
            IsForbidden = isForbidden,
            Message = isForbidden ? 
                $"'{dto.PointCategory}' kategorisi '{dto.TargetCategory}' üzerine eklenemez" :
                $"'{dto.PointCategory}' kategorisi '{dto.TargetCategory}' üzerine eklenebilir"
        });
    }
}