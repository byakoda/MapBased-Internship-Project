using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.EntityFrameworkCore;

using Basarsoft.Api.Interfaces;
using Basarsoft.Api.Infrastructure;
using Basarsoft.Api.Infrastructure.Repositories;
using Basarsoft.Api.Rules;

// Entity alias’ları
using EntityGeometry    = Basarsoft.Api.Entity.Geometry;
using CreateGeometryDto = Basarsoft.Api.Entity.CreateGeometryDto;
using UpdateGeometryDto = Basarsoft.Api.Entity.UpdateGeometryDto;
using AppGeometryType   = Basarsoft.Api.Entity.GeometryType;

// NTS alias’ları
using NTS = NetTopologySuite.Geometries;
using NetTopologySuite.IO;
using NetTopologySuite;
using Basarsoft.Api.Rules;

namespace Basarsoft.Api.Services
{
    /// <summary>
    /// IGeometryService'in UoW + GenericRepository ile çalışan implementasyonu.
    /// </summary>
    public class UowGeometryService : IGeometryService
    {
        private readonly IUnitOfWork _uow;
        private readonly IGenericRepository<EntityGeometry> _repo;
        private readonly WKTReader _wkt;

        public UowGeometryService(IUnitOfWork uow)
        {
            _uow = uow;
            _repo = _uow.Repository<EntityGeometry>();
            // NTS servisleri (SRID vb. için)
            _wkt = new WKTReader(NtsGeometryServices.Instance);
        }

        public IEnumerable<EntityGeometry> GetAll(AppGeometryType? type = null)
        {
            var q = _repo.Query().AsNoTracking();
            if (type.HasValue)
                q = q.Where(x => x.Type == type.Value);
            return q.ToList();
        }

        public EntityGeometry? GetById(int id)
        {
            return _repo.Query().AsNoTracking().FirstOrDefault(x => x.Id == id);
        }

        public EntityGeometry Add(CreateGeometryDto dto)
        {
            if (dto is null) throw new ArgumentException("Payload is null.");
            var g = ParseWkt(dto.WKT);
            g.SRID = 4326;

            var type = MapToAppType(g);
            EnsureNotDuplicate(type, g);

            // Placement rule kontrolü (Point eklerken LineString üzerine vb.)
            ValidatePlacementRules(type, g, dto.Category);

            var entity = new EntityGeometry
            {
                Name = dto.Name?.Trim() ?? "",
                Type = type,
                Geom = g,
                Category = string.IsNullOrWhiteSpace(dto.Category) ? null : dto.Category!.Trim()
            };

            _repo.Add(entity);
            _uow.SaveChanges();

            return entity;
        }

        public IReadOnlyList<EntityGeometry> AddRange(IReadOnlyList<CreateGeometryDto> dtos)
        {
            if (dtos is null || dtos.Count == 0) throw new ArgumentException("At least one item is required.");

            // Aynı request içinde yinelenenleri eleyelim (topolojik eşitliğe göre)
            var parsed = new List<(CreateGeometryDto dto, NTS.Geometry geom, AppGeometryType type)>();
            foreach (var dto in dtos)
            {
                var g = ParseWkt(dto.WKT);
                g.SRID = 4326;
                var t = MapToAppType(g);

                // batch içi aynı olanı at
                if (parsed.Any(x => x.type == t && x.geom.EqualsTopologically(g)))
                    continue;

                parsed.Add((dto, g, t));
            }

            // DB’de zaten olanları ele
            foreach (var group in parsed.GroupBy(x => x.type))
            {
                var existing = _repo.Query().AsNoTracking().Where(e => e.Type == group.Key).ToList();
                parsed.RemoveAll(x => existing.Any(e => e.Geom != null && e.Geom.EqualsTopologically(x.geom)));
            }

            var entities = parsed.Select(x => new EntityGeometry
            {
                Name = x.dto.Name?.Trim() ?? "",
                Type = x.type,
                Geom = x.geom
            }).ToList();

            if (entities.Count == 0)
                throw new ArgumentException("No new item to insert. All items are duplicates.");

            _repo.AddRange(entities);
            _uow.SaveChanges();

            return entities;
        }

        public EntityGeometry? Update(int id, UpdateGeometryDto dto)
        {
            var entity = _repo.GetById(id);
            if (entity is null) return null;

            // İsim güncelle
            if (!string.IsNullOrWhiteSpace(dto.Name))
                entity.Name = dto.Name.Trim();

            if (!string.IsNullOrWhiteSpace(dto.WKT))
            {
                var g = ParseWkt(dto.WKT);
                g.SRID = 4326;
                var t = MapToAppType(g);

                // Kendisi hariç duplicate kontrolü
                EnsureNotDuplicate(t, g, excludeId: id);

                // Placement rule kontrolü (güncellerken)
                ValidatePlacementRules(t, g, dto.Category ?? entity.Category);

                entity.Type = t;
                entity.Geom = g;
            }

            // Kategori güncelle (Point, LineString, Polygon için)
            if (entity.Type == AppGeometryType.Point || entity.Type == AppGeometryType.LineString || entity.Type == AppGeometryType.Polygon)
            {
                var oldCategory = entity.Category;
                entity.Category = string.IsNullOrWhiteSpace(dto.Category) ? entity.Category : dto.Category!.Trim();
                
                // Eğer kategori değiştiyse validation yap
                if (oldCategory != entity.Category && !string.IsNullOrWhiteSpace(entity.Category))
                {
                    if (entity.Type == AppGeometryType.Point)
                    {
                        // Point kategorisi değiştiyse, bu Point'in yeni kategorisine göre kontrol et
                        ValidatePlacementRules(entity.Type, entity.Geom, entity.Category);
                    }
                    else if (entity.Type == AppGeometryType.LineString || entity.Type == AppGeometryType.Polygon)
                    {
                        // LineString/Polygon kategorisi değiştiyse, üzerindeki tüm Point'leri kontrol et
                        ValidateExistingPointsOnGeometry(entity);
                    }
                }
            }

            _repo.Update(entity);
            _uow.SaveChanges();

            return entity;
        }

        public bool Delete(int id)
        {
            var entity = _repo.GetById(id);
            if (entity is null) return false;

            _repo.Remove(entity);
            _uow.SaveChanges();
            return true;
        }

        // --- Helpers ---

        private NTS.Geometry ParseWkt(string? wkt)
        {
            if (string.IsNullOrWhiteSpace(wkt))
                throw new ArgumentException("WKT is required.");

            // JSON newline kaçışlarını tolere et
            wkt = wkt.Replace("\\n", " ").Replace("\n", " ").Replace("\r", " ").Trim();

            try
            {
                var g = _wkt.Read(wkt);
                return g;
            }
            catch
            {
                throw new ArgumentException("Invalid WKT.");
            }
        }

        private AppGeometryType MapToAppType(NTS.Geometry g) =>
            g switch
            {
                NTS.Point      => AppGeometryType.Point,
                NTS.LineString => AppGeometryType.LineString,
                NTS.Polygon    => AppGeometryType.Polygon,
                _              => throw new ArgumentException("Only POINT, LINESTRING, POLYGON are supported.")
            };

        private void EnsureNotDuplicate(AppGeometryType type, NTS.Geometry g, int? excludeId = null)
        {
            var query = _repo.Query().AsNoTracking().Where(x => x.Type == type);
            if (excludeId.HasValue) query = query.Where(x => x.Id != excludeId.Value);

            if (query.ToList().Any(x => x.Geom != null && x.Geom.EqualsTopologically(g)))
                throw new ArgumentException("An identical geometry already exists (same coordinates).");
        }

        /// <summary>
        /// LineString/Polygon kategorisi değiştiğinde, üzerindeki mevcut Point'leri kontrol eder
        /// </summary>
        private void ValidateExistingPointsOnGeometry(EntityGeometry targetGeometry)
        {
            if (string.IsNullOrWhiteSpace(targetGeometry.Category)) return;

            // Bu LineString/Polygon üzerindeki tüm Point'leri bul
            var pointsOnGeometry = _repo.Query()
                .Where(g => g.Type == AppGeometryType.Point && 
                           !string.IsNullOrWhiteSpace(g.Category))
                .ToList()
                .Where(g => IsRelatedToPoint(targetGeometry.Type, targetGeometry.Geom, g.Geom as NTS.Point))
                .ToList();

            // Her Point için kategori kombinasyonu kontrolü yap
            var comboRepo = _uow.Repository<Basarsoft.Api.Rules.CategoryCombinationRule>();
            foreach (var point in pointsOnGeometry)
            {
                var isForbidden = comboRepo.Query().Any(r =>
                    r.PointCategory == point.Category &&
                    r.TargetCategory == targetGeometry.Category &&
                    r.IsForbidden);

                if (isForbidden)
                {
                    throw new ArgumentException(
                        $"Point category '{point.Category}' is not allowed on {targetGeometry.Type} category '{targetGeometry.Category}'. " +
                        $"Please remove or change the category of the conflicting point first.");
                }
            }
        }

        private void ValidatePlacementRules(AppGeometryType newGeomType, NTS.Geometry newGeom, string? pointCategory)
        {
            // Yalnızca Point için kategori kontrolü yapılır; DB kuralları kullanılmaz.
            if (newGeomType != AppGeometryType.Point) return;

            var pt = newGeom as NTS.Point; if (pt == null) return;
            var cat = (pointCategory ?? string.Empty).Trim();

            foreach (var target in new[] { AppGeometryType.LineString, AppGeometryType.Polygon })
            {
                // Nokta bu hedef tipteki herhangi bir geometri ile ilişkili mi?
                var relatedGeometries = _repo.Query().AsNoTracking()
                    .Where(x => x.Type == target)
                    .ToList()
                    .Where(x => x.Geom != null && IsRelatedToPoint(target, x.Geom, pt))
                    .ToList();
                if (!relatedGeometries.Any()) continue;

                        // Kategori kombinasyonu kontrolü (DB'den)
        var comboRepo = _uow.Repository<Basarsoft.Api.Rules.CategoryCombinationRule>();
                foreach (var relatedGeom in relatedGeometries)
                {
                    var targetCategory = relatedGeom.Category;
                    if (!string.IsNullOrWhiteSpace(targetCategory))
                    {
                        var isForbidden = comboRepo.Query().Any(r => 
                            r.PointCategory == cat && 
                            r.TargetCategory == targetCategory && 
                            r.IsForbidden);
                        
                        if (isForbidden)
                            throw new ArgumentException($"Point category '{cat}' is not allowed on {target} category '{targetCategory}'.");
                    }
                }

                // Genel kural kontrolü (eski sistem)
                var rulesRepo = _uow.Repository<PlacementRule>();
                var dbRule = rulesRepo.Query().AsNoTracking().FirstOrDefault(r => r.TargetType == target);
                IEnumerable<string> allowedSrc;
                IEnumerable<string> deniedSrc;
                if (dbRule != null)
                {
                    allowedSrc = dbRule.GetAllowed();
                    deniedSrc  = dbRule.GetDenied();
                }
                else
                {
                    var defaults = Basarsoft.Api.Rules.PlacementRuleDefaults.Get(target) ?? (Array.Empty<string>(), Array.Empty<string>());
                    allowedSrc = defaults.Item1;
                    deniedSrc  = defaults.Item2;
                }

                // Türkçe karakter uyumu için normalize et
                var allowed = new HashSet<string>(allowedSrc.Select(Basarsoft.Api.Rules.PlacementRuleDefaults.NormalizeCategory), StringComparer.Ordinal);
                var denied  = new HashSet<string>(deniedSrc.Select(Basarsoft.Api.Rules.PlacementRuleDefaults.NormalizeCategory),  StringComparer.Ordinal);

                var ncat = Basarsoft.Api.Rules.PlacementRuleDefaults.NormalizeCategory(cat);
                if (!string.IsNullOrEmpty(ncat) && denied.Contains(ncat))
                    throw new ArgumentException($"This point category is not allowed on {target}: '{cat}'.");
                if (allowed.Count > 0 && (string.IsNullOrEmpty(ncat) || !allowed.Contains(ncat)))
                    throw new ArgumentException($"Only these categories are allowed on {target}: {string.Join(", ", allowed)}.");
            }
        }

        // ApplyDefaultsOrThrow kaldırıldı; sadece PlacementRuleDefaults + mekânsal ilişki kullanıyoruz.

        private static bool IsRelatedToPoint(AppGeometryType targetType, NTS.Geometry targetGeom, NTS.Point point)
        {
            // EPSG:4326 derecesinde ~5 metre tolerans (yaklaşık)
            const double bufferDeg = 0.00005; // ~5-6 m
            switch (targetType)
            {
                case AppGeometryType.LineString:
                    if (targetGeom is NTS.LineString line)
                        return line.Buffer(bufferDeg).Covers(point); // çizgi çevresinde toleranslı
                    return false;
                case AppGeometryType.Polygon:
                    if (targetGeom is NTS.Polygon poly)
                        return poly.Buffer(bufferDeg).Covers(point); // sınır ve yakın çevre
                    return false;
                default:
                    return false;
            }
        }
    }
}
